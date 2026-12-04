{
  description = "coding-agent-kanban-turns: the kanban turn responses' Claude Code plugin";

  inputs = {
    # Rolling, for a current Node: the plugin's tests run TypeScript straight
    # through `node --test`, and its TypeScript 7 wants a recent runtime.
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
    flake-parts = {
      url = "github:hercules-ci/flake-parts";
      inputs.nixpkgs-lib.follows = "nixpkgs";
    };
    systems.url = "github:nix-systems/default";
    # flakeModules.claudePlugin, which builds `plugin` and adds the
    # `plugin-build` command. agent-plugins-nixpkgs takes this repository as
    # its coding-agent-kanban-turns input, so that input follows this flake
    # (`""`) rather than locking another copy of it, and the two lock files
    # don't nest each other at every update.
    agent-plugins-nixpkgs = {
      url = "github:nhooey/agent-plugins-nixpkgs";
      inputs = {
        nixpkgs.follows = "nixpkgs";
        flake-parts.follows = "flake-parts";
        coding-agent-kanban-turns.follows = "";
        devshell.follows = "agent-skills-nix/devshell";
        treefmt-nix.follows = "treefmt-nix";
      };
    };
    # The dev-shell skills wiring (flakeModules.devshellSkills), which
    # bundles numtide/devshell. The skill sources are not inputs here: they
    # live only in nix/skills-devshell/'s lock, which the dev shell runs on
    # entry, so this flake stays a leaf with no skill inputs.
    agent-skills-nix = {
      url = "github:nhooey/agent-skills-nix";
      inputs.nixpkgs.follows = "nixpkgs";
    };
    treefmt-nix = {
      url = "github:numtide/treefmt-nix";
      inputs.nixpkgs.follows = "nixpkgs";
    };
    # Provides `packages.<system>.plans` for `checks.<system>.plans`.
    software-design-skills = {
      url = "github:nhooey/software-design-skills";
      inputs = {
        nixpkgs.follows = "nixpkgs";
        systems.follows = "systems";
        flake-parts.follows = "flake-parts";
        treefmt-nix.follows = "treefmt-nix";
        agent-skills-nix.follows = "agent-skills-nix";
      };
    };
  };

  outputs =
    {
      flake-parts,
      systems,
      ...
    }@inputs:
    flake-parts.lib.mkFlake { inherit inputs; } {
      systems = import systems;
      imports = [
        # Builds plugin/ as packages.plugin, and adds the `plugin-build`
        # command that links it to result-plugin.
        inputs.agent-plugins-nixpkgs.flakeModules.claudePlugin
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
          config,
          lib,
          pkgs,
          system,
          ...
        }:
        let
          # The one Node: the plugin's node_modules are built with it, and the
          # dev shell and the checks run it.
          nodejs = pkgs.nodejs_26;

          # The package nodejs's own `node` is, without npm: the one the
          # skill's wrapper runs kanban.js with.
          nodejsSlim = pkgs."nodejs-slim_${lib.versions.major nodejs.version}";

          # plugin/'s npm dependencies (the YAML parser, and for
          # development TypeScript, Node's types, Jest's expect, fast-check,
          # for the property tests, ajv, which checks the protocol's
          # spec against its schema, and dependency-cruiser, with swc as
          # its TypeScript parser, which holds the core's imports to its
          # layers), each
          # fetched by the integrity hash its
          # package-lock.json records: no `npm ci`, and no hash to keep
          # beside the lock. Built from the two files alone, so an edit
          # elsewhere in plugin/ rebuilds nothing.
          pluginNodeModules = pkgs.importNpmLock.buildNodeModules {
            package = builtins.fromJSON (builtins.readFile ./plugin/package.json);
            packageLock = builtins.fromJSON (builtins.readFile ./plugin/package-lock.json);
            inherit nodejs;
          };

          # The library the plugin runs, the YAML parser, bundled into
          # one ES module file with its licence beside it, for
          # plugin/vendor/<library>/: the engine loads a hooks module's `claude-code`
          # import and the plugin's own files, as plugin-authoring's
          # reference says, so the library goes in as a file of the
          # plugin's. plugin/vendor/ commits it, for the marketplace
          # install, the build and the checks alike, and checks.vendor holds
          # the committed files to these. A bundle that names node_modules'
          # store path fails to build: it would keep node_modules in the
          # plugin's closure.
          pluginVendor = pkgs.runCommand "coding-agent-kanban-turns-vendor" {
            nativeBuildInputs = [ pkgs.esbuild ];
            nodeModules = "${pluginNodeModules}/node_modules";
            disallowedReferences = [ pluginNodeModules ];
          } (builtins.readFile ./nix/scripts/vendor/bundle.sh);

          # Fails where plugin/vendor/'s committed bundles aren't
          # pluginVendor's, naming the command that refreshes them.
          vendorCheck = pkgs.runCommand "coding-agent-kanban-turns-vendor-check" {
            committed = ./plugin/vendor;
            bundled = pluginVendor;
          } (builtins.readFile ./nix/scripts/vendor/check.sh);

          # The kanban CLI, plugin/cli/, and the core it runs, bundled into
          # one ES module, bin/kanban.js, that runs under Node 20 or later
          # with no node_modules: the derived skill's script where Node is
          # on the path. Built from cli/, src/, types/ and vendor/ alone,
          # with the defaults file inlined, since it runs with no plugin
          # folder beside it, and the YAML parser's licence in
          # share/licenses/. It names no store path, so it runs anywhere.
          kanbanJs = pkgs.runCommand "coding-agent-kanban-turns-kanban-js" {
            nativeBuildInputs = [ pkgs.esbuild ];
            allowedReferences = [ ];
            src = lib.fileset.toSource {
              root = ./plugin;
              fileset = lib.fileset.unions [
                ./plugin/cli
                ./plugin/src
                ./plugin/types
                ./plugin/vendor
              ];
            };
            bundledDefaults = builtins.toJSON (builtins.readFile ./plugin/defaults/config.yaml);
            meta.mainProgram = "kanban.js";
          } (builtins.readFile ./nix/scripts/cli/bundle.sh);

          # The skill's name, its folder's and its frontmatter's, as the
          # spec gives it and tools/skill/render.ts reads it.
          skillName = (lib.importJSON ./plugin/spec/kanban.json).skill.name;

          # The skill derived from the plugin, as plugin/skills/ commits it
          # for a git install: SKILL.md and its worked examples, built by
          # tools/skill/build.ts from the prose fragments, the spec and the
          # golden cases, and scripts/kanban.js with the YAML parser's
          # licence.
          skillFiles = pkgs.runCommand "coding-agent-kanban-turns-skill-files" {
            nativeBuildInputs = [ nodejs ];
            src = lib.fileset.toSource {
              root = ./plugin;
              fileset = lib.fileset.unions [
                ./plugin/package.json
                ./plugin/cli
                ./plugin/spec
                ./plugin/src
                ./plugin/tools
                ./plugin/types
                ./plugin/vendor
              ];
            };
            nodeModules = "${pluginNodeModules}/node_modules";
            inherit kanbanJs;
          } (builtins.readFile ./nix/scripts/skill/build.sh);

          # plugin/skills/ as the flake builds it, the skill's files in
          # their folder and nothing else: checks.skill holds the committed
          # folder to it, and refresh-skill lays it there.
          skillsFolder = pkgs.runCommand "coding-agent-kanban-turns-skills-folder" { } ''
            mkdir $out
            cp -R ${skillFiles} $out/${skillName}
          '';

          # The skill a Nix install carries: skillFiles, with
          # scripts/kanban beside kanban.js, a wrapper that runs it with
          # nodejs-slim's node, for where no Node is on the path. The
          # wrapper names a store path, so the committed copy leaves it
          # out. packages.plugin copies this into skills/, and it is
          # packages.skill-standalone, for a harness that loads skills but
          # not Claude Code plugins.
          skill = pkgs.runCommand "coding-agent-kanban-turns-skill" {
            files = skillFiles;
            node = nodejsSlim;
            shell = pkgs.runtimeShell;
          } (builtins.readFile ./nix/scripts/skill/wrap.sh);

          # The plugin as Claude Code loads it, the skill under skills/: the
          # claudePlugin module's build, with the skill copied in after.
          plugin = inputs.agent-plugins-nixpkgs.lib.mkClaudePlugin pkgs {
            inherit (config.agent-plugins.claudePlugin) src include;
            postPatch = ''
              mkdir -p skills
              cp -R ${skill} skills/${skillName}
            '';
          };

          # Fails where plugin/skills/ isn't skillsFolder, file for file
          # and mode for mode, or is missing, naming the command that lays
          # it. A folder git doesn't track is missing to the flake.
          skillCheck = pkgs.runCommand "coding-agent-kanban-turns-skill-check" {
            committed = if builtins.pathExists ./plugin/skills then ./plugin/skills else "";
            built = skillsFolder;
          } (builtins.readFile ./nix/scripts/skill/check.sh);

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
                  src = ./plugin;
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
          # One nixpkgs for every output, which allows one unfree package
          # by name: claude-code, the claude CLI checks.validate runs
          # `claude plugin validate` with.
          _module.args.pkgs = import inputs.nixpkgs {
            inherit system;
            config.allowUnfreePredicate = package: inputs.nixpkgs.lib.getName package == "claude-code";
          };

          # The plugin as Claude Code loads it: plugin/ with only what runs,
          # its manifest, hooks, pure core, shipped defaults, the types the
          # manifest names and vendor/'s bundled YAML parser and its types. The
          # tests, the engine-driven tests, the tools and the npm files stay
          # out: every other npm dependency is for development. The derived
          # skill goes in skills/, copied from its build rather than from
          # plugin/skills/, so it carries the wrapper that runs kanban.js
          # with the Nix store's node. agent-plugins-nixpkgs installs this
          # through its nix-darwin module, and a `--plugin-dir
          # result-plugin` session loads it after `plugin-build`.
          agent-plugins.claudePlugin = {
            enable = true;
            src = ./plugin;
            include = [
              ".claude-plugin/plugin.json"
              "defaults"
              "hooks"
              "src"
              "types"
              "vendor"
            ];
          };

          packages = {
            # The claudePlugin module defines packages.plugin from src and
            # include alone, and takes no postPatch to copy the skill in,
            # so this definition, the module's builder given one, replaces
            # its; without mkForce the two would conflict.
            plugin = lib.mkForce plugin;
            default = config.packages.plugin;
            kanban-js = kanbanJs;
            # The derived skill alone, the folder packages.plugin copies
            # into skills/, for a harness that loads skills but not Claude
            # Code plugins; not for beside the plugin, where it would load
            # the instructions a second time under an unprefixed name.
            skill-standalone = skill;
          };

          legacyPackages = {
            # plugin/skills/ as the flake builds it, which refresh-skill
            # builds and lays; no package of its own, being only the
            # committed copy's source.
            skills-folder = skillsFolder;
            # The repository's own derivations in the plugin's closure,
            # which check-reproducible rebuilds and compares, beside
            # kanban-js, skill-standalone and the plugin, which are
            # packages: the skill's files before the wrapper is added, and
            # the bundled libraries in vendor/.
            skill-files = skillFiles;
            vendor = pluginVendor;
          };

          # Repo-specific packages and commands, merged onto the modules'.
          devshells.default = {
            packages = [
              nodejs
              pkgs.git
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
            devshell.startup.link-node-modules.text = builtins.readFile ./nix/scripts/link-node-modules.sh;
            devshell.startup.lay-vendor.text = builtins.readFile ./nix/scripts/vendor/lay.sh;
            commands = [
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
                command = builtins.readFile ./nix/scripts/vendor/lay.sh;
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
          # same as kanban.js and its wrapper running it; and the committed
          # skill against the flake's. The hooks' type-check and
          # test/engine/ need the engine (its API declarations, and claude
          # plugin test), which a build has not; check-reproducible, in the
          # dev shell, builds each of the repository's own derivations in
          # the plugin's closure twice.
          checks = {
            plugin =
              let
                folder = "${config.packages.plugin}/skills/${skillName}";
              in
              pkgs.runCommand "coding-agent-kanban-turns-plugin-check" { } ''
                test -f ${folder}/SKILL.md
                diff -r ${folder} ${config.packages.skill-standalone}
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
                  claude plugin validate ${config.packages.plugin} > validate.log 2>&1 || status=$?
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
            # Validate the declarative plan tree under agents/plans/.
            plans =
              pkgs.runCommand "coding-agent-kanban-turns-plans-check"
                {
                  src = pkgs.lib.fileset.toSource {
                    root = ./.;
                    fileset = ./agents/plans;
                  };
                  nativeBuildInputs = [
                    inputs.software-design-skills.packages.${system}.plans
                  ];
                }
                ''
                  plans check --plans "$src/agents/plans"
                  touch "$out"
                '';
          };

          treefmt = {
            projectRootFile = "flake.nix";
            programs.nixfmt.enable = true;
          };
        };
    };
}
