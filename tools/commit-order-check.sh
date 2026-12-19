#!/usr/bin/env bash
# commit-order-check.sh <repo> <base> <head> <evidence-path>...   (env NEUTRAL="docs" space-separated, default "docs")
# Mistake #23 (third occurrence, ACCEPT-CHECK-1). v2 (2026-10-27): v1 ("no code after the first evidence commit")
# wrongly failed the ACCEPTED fixture fx-m6r17 (evidence, then a code fix, then refreshed evidence = legitimate).
# The rule that matters: evidence must be produced AFTER the final code. Paths are evidence / neutral (docs) / code.
#   LAST_CODE  = last commit in base..head touching a code path.
#   FAIL NO_EVIDENCE_AFTER_LAST_CODE   no evidence-touching commit after LAST_CODE (or none at all).
#   FAIL MIXED_CODE_AND_EVIDENCE       LAST_CODE also touches evidence (evidence cannot be produced on its own commit).
#   FAIL REPORT_CODE_SHA_MISMATCH      REPORT.json at head has "CODE_SHA" != LAST_CODE.
#   FAIL MERGE_COMMIT                  any merge in base..head.
# Exit 0 PASS, 1 FAIL, 2 input error. Same script for worker and controller. Superseded by deliver_check C3 when delivered.
set -uo pipefail
[ $# -ge 4 ] || { echo "usage: $0 repo base head evidence-path..." >&2; exit 2; }
R=$1 B=$2 H=$3; shift 3; EV=("$@"); read -r -a NE <<< "${NEUTRAL-docs}"
g(){ git -C "$R" "$@"; }
g rev-parse -q --verify "$B^{commit}" >/dev/null && g rev-parse -q --verify "$H^{commit}" >/dev/null || { echo "INPUT_ERROR bad commit" >&2; exit 2; }
g merge-base --is-ancestor "$B" "$H" || { echo "INPUT_ERROR base not ancestor of head" >&2; exit 2; }
under(){ local p=$1 e; shift; for e in "$@"; do e=${e%/}; { [ "$p" = "$e" ] || [[ "$p" == "$e/"* ]]; } && return 0; done; return 1; }
fail=0; [ -n "$(g rev-list --merges "$B..$H")" ] && { echo "FAIL MERGE_COMMIT"; fail=1; }
last_code="" last_code_ev=0 ev_after=0
for c in $(g rev-list --reverse "$B..$H"); do
  code=0 ev=0
  while IFS= read -r p; do
    [ -n "$p" ] || continue
    if under "$p" "${EV[@]}"; then ev=1; elif [ ${#NE[@]} -gt 0 ] && under "$p" "${NE[@]}"; then :; else code=1; fi
  done < <(g diff-tree --no-commit-id --name-only -r --no-renames "$c")
  if [ $code = 1 ]; then last_code=$c; last_code_ev=$ev; ev_after=0; elif [ $ev = 1 ]; then ev_after=1; fi
done
[ -z "$last_code" ] && { echo "FAIL NO_CODE_COMMIT (nothing to bind evidence to)"; fail=1; }
if [ -n "$last_code" ]; then
  [ $last_code_ev = 1 ] && { echo "FAIL MIXED_CODE_AND_EVIDENCE commit=${last_code:0:12}"; fail=1; }
  [ $ev_after = 0 ] && { echo "FAIL NO_EVIDENCE_AFTER_LAST_CODE last_code=${last_code:0:12}"; fail=1; }
  rep=$(g show "$H:REPORT.json" 2>/dev/null | grep -oE '"CODE_SHA"[[:space:]]*:[[:space:]]*"[0-9a-f]+"' | grep -oE '[0-9a-f]{7,}' | head -1)
  if [ -n "$rep" ] && [[ "$last_code" != "$rep"* ]]; then echo "FAIL REPORT_CODE_SHA_MISMATCH report=$rep last_code=${last_code:0:12}"; fail=1; fi
fi
[ $fail = 0 ] && echo "commit-order PASS (last code commit: ${last_code:0:12})"; exit $fail
