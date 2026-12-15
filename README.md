Fix a false failure in the production cutover check.

`cutover.py` looks for a backoffice JS asset in the `/ops` HTML with `/_bo/_next/static/[^"]+.js`. The dot was not escaped, so a CSS chunk whose hash contains "1js" (`0w5uff21jss4j.css` in S96) matched as `…/0w5uff21js`. That path returns 404, and the cutover rolled back a healthy release.

The regex is now `[^"]+?\.js(?=")`, so it only matches paths that really end in `.js`. The fix was already used for the S96 cutover on the server, which passed. The old per-release scripts (`cutover-sNN.py`) are left as they are, since they are a record and are not run again.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
