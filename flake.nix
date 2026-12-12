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
    # flakeModules.claudePlugin, which builds `plugin`.
    agent-plugins-nix = {
      url = "github:nhooey/agent-plugins-nix";
      inputs = {
        nixpkgs.follows = "nixpkgs";
        flake-parts.follows = "flake-parts";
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

      # Partition development-only outputs (`checks`, `devShells`, `formatter`)
      # into `./dev`, keeping `agent-skills-nix`, `treefmt-nix`,
      # `document-skills`, and `declarative-plans` out of the root `flake.lock`
      # for downstream consumers.
      imports = [
        inputs.flake-parts.flakeModules.partitions
        # Builds plugin/ as packages.plugin.
        inputs.agent-plugins-nix.flakeModules.claudePlugin
      ];

      partitionedAttrs = {
        checks = "dev";
        devShells = "dev";
        formatter = "dev";
      };

      partitions.dev = {
        extraInputsFlake = ./dev;
        module = {
          imports = [
            ./dev/flake-module.nix
          ];
        };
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
          plugin = inputs.agent-plugins-nix.lib.mkClaudePlugin pkgs {
            inherit (config.agent-plugins.claudePlugin) src include;
            postPatch = ''
              mkdir -p skills
              cp -R ${skill} skills/${skillName}
            '';
          };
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
          # with the Nix store's node. agent-plugins-nix installs this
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
        };
    };
}
