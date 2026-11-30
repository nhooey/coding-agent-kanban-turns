# Bundle the plugin's runtime libraries from the flake's node_modules
# ($nodeModules) into $out, one ES module file each in a folder of its own,
# for plugin/vendor/: <library>/<library>.js, with the library's licence
# beside it, as LICENSE.
#
# The engine loads only the plugin's own files, so each library goes in as
# a file of the plugin's, which the core imports by a relative path.
#
# esbuild names each source file in a comment, by its path from the
# working folder: run from inside node_modules, those paths start at the
# package's name, so no store path is written into a bundle, where it would
# tie the bundle to this build and keep node_modules in the plugin's
# closure.
cd "$nodeModules"

# bundle <library> <entry>: the package <library>, from its ES module at
# <entry>, a path inside the package, bundled into $out/<library>/.
bundle() {
  mkdir -p "$out/$1"
  esbuild "$1/$2" \
    --bundle --format=esm --platform=neutral --log-level=warning \
    --outfile="$out/$1/$1.js"
  cp "$1/LICENSE" "$out/$1/LICENSE"
}

bundle immutable dist/immutable.es.js
bundle yaml browser/index.js

if grep --recursive --files-with-matches "$NIX_STORE" "$out"; then
  echo "vendor/bundle.sh: a store path is left in the files above" >&2
  exit 1
fi
