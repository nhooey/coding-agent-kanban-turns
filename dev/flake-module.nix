{
  inputs,
  self,
  ...
}:
{
  imports = [
    # Bundles numtide/devshell, the skills startup that installs
    # nix/skills-devshell/'s skills into .agents/skills, and the check, fmt,
    # update-flake, reap-skills and update-skills-devshell commands.
    inputs.agent-skills-nix.flakeModules.devshellSkills
    inputs.treefmt-nix.flakeModule
  ];

  agent-skills-nix.devshellSkills = {
    name = "coding-agent-kanban-turns";
    dir = "nix/skills-devshell";
    motd = ''
      {bold}{14}🧠 Entering the coding-agent-kanban-turns dev shell{reset}
      Run {bold}menu{reset} to list available commands.
    '';
  };

  perSystem =
    {
      lib,
      pkgs,
      system,
      ...
    }:
    let
      # The one Node: the plugin's node_modules are built with it, and the
      # dev shell and the checks run it.
      nodejs = pkgs.nodejs_26;

      pluginNodeModules = pkgs.importNpmLock.buildNodeModules {
        package = builtins.fromJSON (builtins.readFile ../plugin/package.json);
        packageLock = builtins.fromJSON (builtins.readFile ../plugin/package-lock.json);
        inherit nodejs;
      };

      pluginVendor = self.legacyPackages.${system}.vendor;
      kanbanJs = self.packages.${system}.kanban-js;
      skillsFolder = self.legacyPackages.${system}.skills-folder;
      skillName = (lib.importJSON ../plugin/spec/kanban.json).skill.name;

      plansPkg = inputs.declarative-plans.packages.${system}.plans;
      markdownSentencePerLine = inputs.document-skills.packages.${system}.markdown-sentence-per-line;

      # Fails where plugin/vendor/'s committed bundles aren't
      # pluginVendor's, naming the command that refreshes them.
      vendorCheck = pkgs.runCommand "coding-agent-kanban-turns-vendor-check" {
        committed = ../plugin/vendor;
        bundled = pluginVendor;
      } (builtins.readFile ../nix/scripts/vendor/check.sh);

      # Fails where plugin/skills/ isn't skillsFolder, file for file
      # and mode for mode, or is missing, naming the command that lays
      # it. A folder git doesn't track is missing to the flake.
      skillCheck = pkgs.runCommand "coding-agent-kanban-turns-skill-check" {
        committed = if builtins.pathExists ../plugin/skills then ../plugin/skills else "";
        built = skillsFolder;
      } (builtins.readFile ../nix/scripts/skill/check.sh);

      # Runs one of plugin/package.json's scripts in a writable copy of
      # plugin/, with the flake's node_modules linked in, against the
      # committed bundles in vendor/ that the plugin ships, with `env`
      # set.
      pluginCheckWith =
        env: name: script:
        pkgs.runCommand "coding-agent-kanban-turns-${name}"
          (
            env
            // {
              nativeBuildInputs = [ nodejs ];
              src = ../plugin;
            }
          )
          ''
            cp -R "$src" plugin
            chmod -R u+w plugin
            cd plugin
            ln -s ${pluginNodeModules}/node_modules node_modules
            export HOME="$TMPDIR/home"
            npm run --silent ${script}
            touch $out
          '';
      pluginCheck = pluginCheckWith { };
    in
    {
      # Repo-specific packages and commands, merged onto the modules'.
      devshells.default = {
        packages = [
          nodejs
          pkgs.git
          plansPkg
          markdownSentencePerLine
          pkgs.babashka
        ];
        env = [
          {
            name = "PLUGIN_NODE_MODULES";
            value = "${pluginNodeModules}/node_modules";
          }
          {
            name = "PLUGIN_VENDOR";
            value = "${pluginVendor}";
          }
        ];
        devshell.startup.link-node-modules.text = builtins.readFile ../nix/scripts/link-node-modules.sh;
        devshell.startup.lay-vendor.text = builtins.readFile ../nix/scripts/vendor/lay.sh;
        commands = [
          {
            category = "build";
            name = "plugin-build";
            help = "build the Claude Code plugin (plugin) into result-plugin";
            command = ''nix build "$PRJ_ROOT#plugin" --out-link "$PRJ_ROOT/result-plugin"'';
          }
          {
            category = "test";
            name = "tests";
            help = "run the core's tests under node --test (npm test in plugin/)";
            command = ''cd "$PRJ_ROOT/plugin" && npm test -- "$@"'';
          }
          {
            category = "test";
            name = "typecheck";
            help = "type-check the core and its tests (npm run typecheck in plugin/)";
            command = ''cd "$PRJ_ROOT/plugin" && npm run typecheck'';
          }
          {
            category = "test";
            name = "layers";
            help = "check that every import goes one way between the core's layers, with no cycle and no effect in src/ (dependency-cruiser, npm run layers in plugin/)";
            command = ''cd "$PRJ_ROOT/plugin" && npm run --silent layers'';
          }
          {
            category = "test";
            name = "typecheck-plugin";
            help = "type-check the hooks against the engine's API, which Claude Code lays in plugin/.claude-plugin/types/";
            command = ''cd "$PRJ_ROOT/plugin" && npm run typecheck:plugin'';
          }
          {
            category = "test";
            name = "plugin-test";
            help = "claude plugin validate, then the engine-driven tests in plugin/test/engine/ (needs the claude CLI)";
            command = ''bash "$PRJ_ROOT/plugin/tools/plugin-test.sh"'';
          }
          {
            category = "build";
            name = "spec-build";
            help = "compile plugin/spec/kanban.yaml into plugin/src/protocol/spec.ts and plugin/spec/kanban.json, and plugin/spec/fragments/ into plugin/src/protocol/fragments.ts, for a commit after either changes";
            command = ''cd "$PRJ_ROOT/plugin" && npm run --silent spec:build'';
          }
          {
            category = "build";
            name = "refresh-vendor";
            help = "lay the flake's bundled YAML parser in plugin/vendor/, as the dev shell does on entry, for a commit when nix flake check says they differ";
            command = builtins.readFile ../nix/scripts/vendor/lay.sh;
          }
          {
            category = "build";
            name = "refresh-skill";
            help = "lay the flake's derived skill in plugin/skills/, as a git install loads it, for a commit when nix flake check says it differs";
            command = ''bash "$PRJ_ROOT/nix/scripts/skill/lay.sh"'';
          }
          {
            category = "test";
            name = "check-reproducible";
            help = "build each of the repository's own derivations in the plugin's closure (kanban.js, the skill's files, the vendor bundles, the skill with its wrapper, the plugin), then rebuild each and compare it with the first build, byte for byte (nix build --rebuild); the nixpkgs inputs aren't rebuilt";
            command = ''
              set -e
              for attribute in kanban-js skill-files vendor skill-standalone plugin; do
                echo "check-reproducible: $attribute"
                nix build "$PRJ_ROOT#$attribute" --no-link
                nix build "$PRJ_ROOT#$attribute" --no-link --rebuild
              done
            '';
          }
        ];
      };

      # What a build can run: the core's type-check, its layers' imports
      # and its tests, the committed bundles against the flake's, and the
      # module and JSON copy the protocol's spec compiles to against the
      # committed ones;
      # kanban.js, run on every golden case; the plugin with its skill under
      # skills/, which `claude plugin validate` accepts, its script the
      # same as kanban.js and its wrapper running it; the committed
      # skill against the flake's; and the declarative plan graph check.
      # The hooks' type-check and test/engine/ need the engine (its API
      # declarations, and claude plugin test), which a build has not;
      # check-reproducible, in the dev shell, builds each of the
      # repository's own derivations in the plugin's closure twice.
      checks = {
        plugin =
          let
            folder = "${self.packages.${system}.plugin}/skills/${skillName}";
          in
          pkgs.runCommand "coding-agent-kanban-turns-plugin-check" { } ''
            test -f ${folder}/SKILL.md
            diff -r ${folder} ${self.packages.${system}.skill-standalone}
            cmp ${folder}/scripts/kanban.js ${kanbanJs}/bin/kanban.js
            ${folder}/scripts/kanban --help | grep --quiet '^Usage: kanban '
            touch $out
          '';
        # `claude plugin validate` on the built plugin, its skill in
        # place, by nixpkgs' claude-code, which validates offline: the
        # variables keep it from reaching for updates, telemetry or
        # anything else it needn't. Its log prints either way.
        validate =
          pkgs.runCommand "coding-agent-kanban-turns-validate"
            {
              nativeBuildInputs = [ pkgs.claude-code ];
              CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC = "1";
              DISABLE_AUTOUPDATER = "1";
              DISABLE_TELEMETRY = "1";
            }
            ''
              export HOME="$TMPDIR/home"
              mkdir -p "$HOME"
              status=0
              claude plugin validate ${self.packages.${system}.plugin} > validate.log 2>&1 || status=$?
              cat validate.log
              [ "$status" -eq 0 ]
              touch $out
            '';
        skill = skillCheck;
        vendor = vendorCheck;
        spec = pluginCheck "spec" "spec:check";
        typecheck = pluginCheck "typecheck" "typecheck";
        layers = pluginCheck "layers" "layers";
        tests = pluginCheck "tests" "test";
        cli-js = pluginCheckWith { KANBAN_JS = "${kanbanJs}/bin/kanban.js"; } "cli-js" "test:built";
        plans =
          pkgs.runCommand "coding-agent-kanban-turns-plans-check"
            {
              nativeBuildInputs = [
                plansPkg
                pkgs.jq
              ];
            }
            ''
              set -euo pipefail
              out_json=$(plans -C ${self} check --json)
              echo "$out_json"
              jq -e '.ok == true and (.errors | length == 0) and (.warnings | length == 0)' <<<"$out_json" >/dev/null
              touch "$out"
            '';
      };

      treefmt = {
        projectRootFile = "flake.nix";
        programs.nixfmt.enable = true;
      };
    };
}
