# Bundle the plugin's runtime libraries from the flake's node_modules
# ($nodeModules) into $out, one ES module file each in a folder of its own,
# for plugin/vendor/: <library>/<library>.js, with the licence of each
# package it holds beside it: the library's as LICENSE, each other's as
# LICENSE-<package>, a scoped package's `@scope/name` written `@scope+name`,
# one file name that no other package's can be, as no package name holds a
# `+`.
#
# The engine loads only the plugin's own files, so each library goes in as
# a file of the plugin's, which the core imports by a relative path.
#
# esbuild names each source file in a comment, and in its metafile, by its
# path from the working folder: run from inside node_modules, those paths
# start at the package's name, so no store path is written into a bundle,
# where it would tie the bundle to this build and keep node_modules in the
# plugin's closure, and the metafile names each package a bundle holds.
cd "$nodeModules"

# licence <library> <package>: the name of <package>'s licence file beside
# the bundle of <library>: LICENSE for the library's own, LICENSE-<package>
# for another's, with a scoped name's `/` written `+`.
licence() {
  if [ "$2" = "$1" ]; then
    echo LICENSE
  else
    echo "LICENSE-$(printf '%s' "$2" | tr / +)"
  fi
}

# licensed <library>: fails where the bundle of <library> holds a package,
# by esbuild's metafile of it, whose licence isn't beside it. Each input's
# package is the first part of its path after the last `node_modules/`, so
# a package nested in another's node_modules is named for itself, and the
# first two for a scoped package, `@scope/name`.
licensed() {
  jq --raw-output '
    .inputs | keys[] | select(test("^[^<].*/"))
    | split("node_modules/") | last | split("/")
    | if (.[0] | startswith("@")) then .[0:2] | join("/") else .[0] end
  ' "$TMPDIR/$1.meta.json" |
    sort --unique |
    while IFS= read -r package; do
      file=$(licence "$1" "$package")
      if [ ! -f "$out/$1/$file" ]; then
        echo "vendor/bundle.sh: $1 bundles $package with no $file beside it" >&2
        exit 1
      fi
    done
}

# bundle <library> <entry>: the package <library>, from its ES module at
# <entry>, a path inside the package, bundled into $out/<library>/.
bundle() {
  mkdir -p "$out/$1"
  esbuild "$1/$2" \
    --bundle --format=esm --platform=neutral --log-level=warning \
    --metafile="$TMPDIR/$1.meta.json" --outfile="$out/$1/$1.js"
  cp "$1/LICENSE" "$out/$1/LICENSE"
  licensed "$1"
}

# bundle_module <library> <module> <package>...: like bundle, but from
# <module>, the text of an ES module that re-exports from files inside
# node_modules by their paths, for a library whose package entry brings in
# more than the core calls; with the licence of each further package the
# bundle holds beside <library>'s, named as `licence` names it.
bundle_module() {
  library=$1
  module=$2
  shift 2
  mkdir -p "$out/$library"
  printf '%s\n' "$module" |
    esbuild --bundle --format=esm --platform=neutral --log-level=warning \
      --sourcefile="$library.js" --metafile="$TMPDIR/$library.meta.json" \
      --outfile="$out/$library/$library.js"
  cp "$library/LICENSE" "$out/$library/LICENSE"
  for package in "$@"; do
    cp "$package/LICENSE" "$out/$library/$(licence "$library" "$package")"
  done
  licensed "$library"
}

bundle immutable dist/immutable.es.js
bundle yaml browser/index.js

# htmlparser2's tokenizer alone, without its parser, its DOM handler and the
# packages they bring in, with the XML entity decoder of `entities`, which
# the tokenizer is built on; htmlparser2's package entry would bring in all.
bundle_module htmlparser2 '
export { default as Tokenizer } from "./htmlparser2/dist/Tokenizer.js";
export { decodeXML } from "./entities/dist/decode.js";
' entities

if grep --recursive --files-with-matches "$NIX_STORE" "$out"; then
  echo "vendor/bundle.sh: a store path is left in the files above" >&2
  exit 1
fi
