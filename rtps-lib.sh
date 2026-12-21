is_port() {
    case "$1" in ''|*[!0-9]*) return 1 ;; esac
    [ "$1" -ge 1 ] && [ "$1" -le 65535 ]
}

is_flag() {
    [ "$1" = "0" ] || [ "$1" = "1" ]
}

is_name() {
    printf '%s' "$1" | grep -Eq '^[A-Za-z0-9_-]{1,32}$'
}

is_uint_range() {
    case "$1" in ''|*[!0-9]*) return 1 ;; esac
    [ "${#1}" -ge "$2" ] && [ "${#1}" -le "$3" ]
}

is_dur() {
    case "$1" in
        '') return 0 ;;
    esac
    case "$1" in
        *ms) num=${1%ms} ;;
        *s) num=${1%s} ;;
        *m) num=${1%m} ;;
        *h) num=${1%h} ;;
        *) return 1 ;;
    esac
    case "$num" in
        ''|*[!0-9]*) return 1 ;;
    esac
    [ "${#num}" -le 6 ]
}

dur_ms() {
    case "$1" in
        *ms) printf '%s' "${1%ms}" ;;
        *s) printf '%s' "$(( ${1%s} * 1000 ))" ;;
        *m) printf '%s' "$(( ${1%m} * 60000 ))" ;;
        *h) printf '%s' "$(( ${1%h} * 3600000 ))" ;;
        *) printf '' ;;
    esac
}
