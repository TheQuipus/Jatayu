import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";

test("ActiveSessionAttention hides while in active room and provides a top-right dismiss button", () => {
  const attentionSrc = fs.readFileSync(
    new URL("../components/expert/ActiveSessionAttention.tsx", import.meta.url),
    "utf8",
  );
  const shellSrc = fs.readFileSync(
    new URL("../components/expert/ExpertShell.tsx", import.meta.url),
    "utf8",
  );
  const shellCss = fs.readFileSync(
    new URL("../components/expert/ExpertShell.module.css", import.meta.url),
    "utf8",
  );
  const contextSrc = fs.readFileSync(
    new URL("../components/expert/ExpertShellContext.tsx", import.meta.url),
    "utf8",
  );
  const detailSrc = fs.readFileSync(
    new URL("../components/expert/requests/ExpertRequestDetail.tsx", import.meta.url),
    "utf8",
  );

  // ExpertShell suppresses ActiveSessionAttention while an active room is open
  assert.match(contextSrc, /export function useExpertActiveRoom/);
  assert.match(shellSrc, /const \[isInActiveRoom, setIsInActiveRoom\] = useState\(false\);/);
  assert.match(shellSrc, /\{!isInActiveRoom && <ActiveSessionAttention \/>\}/);

  // ExpertRequestDetail synchronizes isInActiveRoom and listens for join event
  assert.match(detailSrc, /useExpertActiveRoom\(isInActiveRoom\);/);
  assert.match(detailSrc, /jatayu:expert:join_session/);

  // ActiveSessionAttention renders a top-right close button and persists dismissal per session
  assert.match(attentionSrc, /className=\{styles\.sessionAttentionClose\}/);
  assert.match(attentionSrc, /dismissSession\(session\.id\)/);
  assert.match(attentionSrc, /jatayu_dismissed_session_attention_ids/);
  assert.match(attentionSrc, /jatayu:expert:join_session/);

  // CSS positions close button cleanly in top-right corner
  assert.match(shellCss, /\.sessionAttentionClose\s*\{[\s\S]*?position:\s*absolute;[\s\S]*?top:\s*10px;[\s\S]*?right:\s*10px;/);
});

