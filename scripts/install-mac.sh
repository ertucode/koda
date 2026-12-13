#!/bin/bash

set -euo pipefail

if [[ "$(uname -s)" != "Darwin" ]]; then
    echo "Koda can only be installed into /Applications on macOS." >&2
    exit 1
fi

repo_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
source_app="${repo_dir}/dist/mac-arm64/Koda.app"
applications_dir="/Applications"
destination_app="${applications_dir}/Koda.app"
staging_app="${applications_dir}/.Koda.staging.$$"
backup_app="${applications_dir}/.Koda.previous.$$"

if [[ ! -d "${source_app}" ]]; then
    echo "Built application not found at ${source_app}." >&2
    exit 1
fi

# /Applications is group-writable by the admin group, so administrators can
# install without sudo. Ownership is root:admin (not root:wheel) and the
# directory setgid bit is kept so the next administrator can replace the
# bundle too, while every user can still read and run it.
finalize_permissions() {
    local app_path="$1"
    local owner="$2"

    if [[ "${owner}" == "root" ]]; then
        /usr/sbin/chown -R root:admin "${app_path}"
    else
        /usr/bin/chgrp -R admin "${app_path}"
    fi
    /bin/chmod -R g+w "${app_path}"
    /usr/bin/find "${app_path}" -type d -exec /bin/chmod g+s {} +
    /bin/chmod -R a+rX "${app_path}"
}

install_without_sudo() {
    /bin/rm -rf "${staging_app}"
    /usr/bin/ditto "${source_app}" "${staging_app}"
    finalize_permissions "${staging_app}" "user"
    if [[ -e "${destination_app}" ]]; then
        /bin/mv "${destination_app}" "${backup_app}"
    fi
    /bin/mv "${staging_app}" "${destination_app}"
    /bin/rm -rf "${backup_app}"
}

install_with_authorization() {
    echo "An administrator needs to authorize replacing ${destination_app}..."

    /usr/bin/osascript - "${source_app}" "${staging_app}" "${destination_app}" "${backup_app}" <<'APPLESCRIPT'
on run argv
  set sourcePath to item 1 of argv
  set stagingPath to item 2 of argv
  set destinationPath to item 3 of argv
  set backupPath to item 4 of argv
  set installCommand to "set -e; " & ¬
    "/bin/rm -rf " & quoted form of stagingPath & "; " & ¬
    "/usr/bin/ditto " & quoted form of sourcePath & " " & quoted form of stagingPath & "; " & ¬
    "/usr/sbin/chown -R root:admin " & quoted form of stagingPath & "; " & ¬
    "/bin/chmod -R g+w " & quoted form of stagingPath & "; " & ¬
    "/usr/bin/find " & quoted form of stagingPath & " -type d -exec /bin/chmod g+s {} +; " & ¬
    "/bin/chmod -R a+rX " & quoted form of stagingPath & "; " & ¬
    "if [ -e " & quoted form of destinationPath & " ]; then /bin/mv " & quoted form of destinationPath & " " & quoted form of backupPath & "; fi; " & ¬
    "/bin/mv " & quoted form of stagingPath & " " & quoted form of destinationPath & "; " & ¬
    "/bin/rm -rf " & quoted form of backupPath
  do shell script installCommand with administrator privileges
end run
APPLESCRIPT
}

cleanup_staging() {
    /bin/rm -rf "${staging_app}" 2>/dev/null || true
}
trap cleanup_staging EXIT

# A previous sudo-based install left the bundle owned by root:wheel, which no
# administrator can write to. That one time only, ask for authorization; the
# resulting bundle is group-writable, so later builds need no password.
can_install_without_sudo() {
    [[ -w "${applications_dir}" ]] || return 1
    if [[ -e "${destination_app}" ]]; then
        [[ -w "${destination_app}" ]] || return 1
    fi
    return 0
}

installed=0

if can_install_without_sudo; then
    echo "Installing Koda at ${destination_app}..."
    if install_without_sudo; then
        installed=1
    else
        echo "Direct install failed, falling back to administrator authorization." >&2
    fi
fi

if [[ "${installed}" -eq 0 ]]; then
    if ! install_with_authorization; then
        echo "Koda was not installed: authorization was cancelled or the copy failed." >&2
        exit 1
    fi
fi

echo "Koda was installed successfully at ${destination_app}."
echo "The bundle is writable by the admin group, so every administrator can"
echo "rebuild it without a password, and all users can still run it."
