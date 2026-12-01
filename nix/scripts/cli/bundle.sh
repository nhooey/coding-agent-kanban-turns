# Bundle the kanban CLI, plugin/cli/kanban.ts, with the core it imports and
# those of vendor/'s bundled libraries the core it reaches imports, into one
# ES module, $out/bin/kanban.js, that runs under Node 20 or later with no
# node_modules: what the derived skill runs where Node is on the path.
# The licences of each library the bundle holds go beside it, in
# share/licenses/<library>/, its own as LICENSE and those of the further
# packages its vendor/ bundle holds as LICENSE-<package>, read from
# esbuild's account of the files it bundled, so a library only the
# plugin's hooks reach brings no licence. A library the bundle holds with
# no LICENSE in its vendor/ folder fails the build; that the folder holds
# a LICENSE-<package> for each further package its bundle holds is the
# vendor bundle step's check, which checks.vendor holds vendor/ to.
#
# $src is plugin/'s cli/, src/, types/ and vendor/. The plugin's defaults
# file goes in as BUNDLED_DEFAULTS, $bundledDefaults being its text as a
# JSON string, since kanban.js runs with no plugin folder beside it. Its
# `#!/usr/bin/env node` line is kept as it is, so it finds whichever Node
# the machine running it has.
#
# esbuild names each source file in a comment by its path from the working
# folder, so the bundle is built from inside $src, and no store path is
# written into it; the derivation's empty allowedReferences holds it to
# that.
mkdir -p "$out/bin"
cd "$src"

esbuild cli/kanban.ts \
  --bundle --format=esm --platform=node --target=node20 --log-level=warning \
  --define:BUNDLED_DEFAULTS="$bundledDefaults" \
  --metafile="$TMPDIR/kanban.meta.json" \
  --outfile="$out/bin/kanban.js"
chmod +x "$out/bin/kanban.js"

jq --raw-output '.inputs | keys[] | select(startswith("vendor/")) | split("/")[1]' "$TMPDIR/kanban.meta.json" |
  sort --unique |
  while IFS= read -r library; do
    if [ ! -f "vendor/$library/LICENSE" ]; then
      echo "cli/bundle.sh: kanban.js bundles vendor/$library/ with no LICENSE beside it" >&2
      exit 1
    fi
    mkdir -p "$out/share/licenses/$library"
    cp "vendor/$library"/LICENSE* "$out/share/licenses/$library/"
  done
