# Source this file; do not execute it: the Linear command exists only inside the agent's shell.
#
#   source linear.sh
#   linear_issues YYYY-MM-DD    # writes tickets_done.json and tickets_created.json in the current directory

_linear_json() { awk '/^```json$/{f=1;next} /^```$/{f=0} f'; }

# _linear_facet USER_ID FACET DATE_KEY SINCE OUT
_linear_facet() {
  local skip=0 q page pages="$5.pages"
  : > "$pages"
  while :; do
    q=$(jq -nc --arg u "$1" --arg f "$2" --argjson s "$skip" '{view:{type:"User",userId:$u,facet:$f},limit:50,skip:$s,orderBy:"updatedAt",archiveMode:"all",select:{identifier:true,title:true,team:true,project:true,createdAt:true,updatedAt:true,completedAt:true,url:true}}')
    page=$(mcp-linear listissues -j "$q" | _linear_json)
    jq -ec '.issues' <<<"$page" > /dev/null || { echo "linear_issues: no issues in the response for $2" >&2; rm -f "$pages"; return 1; }
    jq -c '.issues[]' <<<"$page" >> "$pages"
    # Pages are newest-update first, so stop once a page ends before the window.
    [ "$(jq -r --arg s "$4" '.page.hasMore and (.issues[-1].updatedAt[0:10] >= $s)' <<<"$page")" = true ] || break
    skip=$((skip + 50))
  done
  jq -sc --arg k "$3" --arg s "$4" '{issues:[.[] | select((.[$k] // "")[0:10] >= $s) | {id:.identifier,title,team:.team.name,project:.project.name,createdAt,completedAt,url}]}' "$pages" > "$5"
  rm -f "$pages"
  echo "$5: $(jq '.issues|length' "$5")"
}

linear_issues() {
  local me
  me=$(mcp-linear getcurrentuser | _linear_json | jq -r '.user.id') || return 1
  _linear_facet "$me" assigned completedAt "$1" tickets_done.json &&
    _linear_facet "$me" created createdAt "$1" tickets_created.json
}
