#!/usr/bin/env bash
# Run from a source checkout on a desktop. No SDK manager, Gradle tasks or device commands.
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d "${TMPDIR:-/tmp}/sloy-protocol.XXXXXXXX")
trap 'rm -rf "$tmp"' EXIT

check_jvm() {
  local sdk="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/Library/Android/sdk}}"
  local sources="${ANDROID_SOURCES:-$sdk/sources/android-36.1}"
  if [[ ! -f "$sources/android/util/JsonReader.java" ]]; then
    echo "Set ANDROID_SOURCES to the installed Android 36.1 SDK sources." >&2
    exit 1
  fi
  if [[ -n "${JAVA_HOME:-}" ]]; then export PATH="$JAVA_HOME/bin:$PATH"; fi
  # android.jar contains throwing API stubs. Compile the Android implementations unchanged.
  mkdir "$tmp/classes"
  (
    cd "$sources"
    javac --release 17 -encoding UTF-8 -proc:none -classpath "$tmp/classes" -d "$tmp/classes" \
      android/annotation/SystemApi.java android/compat/annotation/UnsupportedAppUsage.java \
      android/ravenwood/annotation/RavenwoodKeepWholeClass.java \
      libcore/api/IntraCoreApi.java libcore/util/{NonNull,Nullable}.java \
      com/android/internal/util/StringPool.java android/util/{JsonReader,JsonScope,JsonToken,MalformedJsonException}.java \
      org/json/{JSON,JSONArray,JSONException,JSONObject,JSONStringer,JSONTokener}.java
  )
  local files=(android/app/src/main/java/dev/sloy/minihost/Protocol.kt protocol/Check.kt)
  if command -v kotlinc >/dev/null; then
    kotlinc -jvm-target 17 -cp "$tmp/classes" "${files[@]}" -include-runtime -d "$tmp/check.jar"
    java -cp "$tmp/classes:$tmp/check.jar" dev.sloy.minihost.CheckKt
  else
    local gradle="${GRADLE_HOME:-}" cache="${GRADLE_USER_HOME:-$HOME/.gradle}/wrapper/dists"
    if [[ -z "$gradle" ]]; then
      for installed in "$cache"/gradle-9.8.1-{bin,all}/*/gradle-9.8.1; do
        if [[ -d "$installed/lib" ]]; then gradle="$installed"; break; fi
      done
    fi
    local stdlib=("$gradle"/lib/kotlin-stdlib-[0-9]*.jar)
    if [[ -z "$gradle" || ! -f "${stdlib[0]}" ]]; then
      echo "Provide kotlinc on PATH or set GRADLE_HOME to Gradle 9.8.1." >&2
      exit 1
    fi
    java -cp "$gradle/lib/*" org.jetbrains.kotlin.cli.jvm.K2JVMCompiler \
      -jvm-target 17 -no-stdlib -no-reflect -cp "$tmp/classes:${stdlib[0]}" "${files[@]}" -d "$tmp/check.jar"
    java -cp "$tmp/classes:$tmp/check.jar:${stdlib[0]}" dev.sloy.minihost.CheckKt
  fi
}

check_swift() {
  swiftc -swift-version 6 ios/Host/Protocol.swift protocol/main.swift -o "$tmp/swift-check"
  "$tmp/swift-check"
}

case "${1:-all}" in
  jvm) check_jvm ;;
  swift) check_swift ;;
  all) check_jvm; check_swift ;;
  *) echo "Usage: bash protocol/check.sh [jvm|swift|all]" >&2; exit 2 ;;
esac
