# in.sh <2359|2405|mac> <program> <arguments…>: runs a small Safari program in your phone's engine, a newer one, or this Mac's own
P=$HOME/Library/Caches/ms-playwright/webkit-$1; [ "$1" = mac ] && { shift; exec "$@"; }; shift; exec env DYLD_FRAMEWORK_PATH=$P DYLD_LIBRARY_PATH=$P __XPC_DYLD_FRAMEWORK_PATH=$P __XPC_DYLD_LIBRARY_PATH=$P "$@"
