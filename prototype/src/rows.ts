// One type for each table in db.ts. Types only: nothing here runs.
// When you add a column in db.ts, add it here too. Yes/no columns are stored as 0 or 1.

export type WorkspaceRow = {
  id: string;
  tenant_id: string;
  name: string;
  forget_epoch: number;
  created_at: number;
  suggest: number;
};
export type AgentRow = {
  id: string;
  tenant_id: string;
  workspace_id: string;
  name: string;
  role: string;
  instructions: string;
  tools_json: string | null;
};
export type SessionRow = {
  id: string;
  tenant_id: string;
  workspace_id: string;
  agent_id: string | null;
  title: string;
  status: "open" | "closed";
  kind: "chat" | "task" | "scheduled";
  parent_session_id: string | null;
  private: number;
  untrusted: number;
  public_only: number;
  last_seq: number;
  epoch: number;
  snapshot_json: string | null;
  created_at: number;
  suggested: number;
  suggest_seq: number;
  mail: number;
  outside: number;
  mail_opened: number;
};
export type RunRow = {
  id: string;
  tenant_id: string;
  workspace_id: string;
  session_id: string;
  root_run_id: string;
  parent_step_id: string | null;
  trigger_type: string;
  trigger_key: string;
  mode: "attended" | "unattended";
  status:
    | "queued"
    | "running"
    | "waiting_approval"
    | "waiting"
    | "paused"
    | "completed"
    | "failed"
    | "cancelled";
  status_reason: string | null;
  cancel_requested: number;
  pause_requested: number;
  calls: number;
  call_limit: number;
  active_ms: number;
  active_limit_ms: number;
  budget_nano: number;
  granted_json: string | null;
  profile: string | null;
  created_at: number;
  ended_at: number | null;
  parked_at: number | null;
};
export type StepRow = {
  id: string;
  tenant_id: string;
  workspace_id: string;
  run_id: string;
  seq: number;
  kind: "model" | "tool";
  status:
    | "ready"
    | "awaiting_approval"
    | "executing"
    | "uncertain"
    | "succeeded"
    | "failed"
    | "denied"
    | "cancelled";
  tool: string | null;
  tool_call_id: string | null;
  input_json: string | null;
  input_hash: string | null;
  output_json: string | null;
  policy_json: string | null;
  usage_json: string | null;
  progress: number;
  attempts: number;
  started_at: number | null;
  ended_at: number | null;
};
export type MessageRow = {
  id: string;
  tenant_id: string;
  workspace_id: string;
  session_id: string;
  client_id: string | null;
  seq: number | null;
  run_id: string | null;
  step_id: string | null;
  role: "user" | "assistant" | "tool";
  origin: string;
  actor_id: string | null;
  parts_json: string;
  raw_json: string | null;
  created_at: number;
};
export type EventRow = {
  session_id: string;
  seq: number;
  tenant_id: string;
  workspace_id: string;
  run_id: string | null;
  payload_json: string;
  at: number;
};
export type TaskRow = {
  id: string;
  tenant_id: string;
  workspace_id: string;
  parent_run_id: string;
  parent_step_id: string;
  task_index: number;
  child_session_id: string;
  child_run_id: string;
  agent_id: string | null;
  public_only: number;
  contract_json: string;
  result_json: string | null;
};
export type MemoryRow = {
  id: string;
  tenant_id: string;
  workspace_id: string;
  user_id: string;
  kind: string;
  subject: string;
  text: string;
  search_terms: string;
  origin: "user_stated" | "user_confirmed" | "agent_inferred" | "external";
  untrusted: number;
  status: "pending" | "active" | "superseded";
  source_session_id: string | null;
  source_message_id: string | null;
  supersedes_id: string | null;
  created_at: number;
  valid_to: number | null;
  quote: string | null;
};
export type SkillRow = {
  id: string;
  tenant_id: string;
  workspace_id: string;
  name: string;
  version: number;
  description: string;
  body: string;
  content_hash: string;
  status: "proposed" | "approved" | "rejected" | "archived" | "suspended";
  tested: number;
  untrusted: number;
  source_run_id: string | null;
  decided_by: string | null;
  created_at: number;
};
export type SkillUseRow = {
  skill_id: string;
  run_id: string;
  tenant_id: string;
  workspace_id: string;
  at: number;
};
export type ApprovalRow = {
  id: string;
  tenant_id: string;
  workspace_id: string;
  session_id: string;
  run_id: string;
  step_id: string;
  action_hash: string;
  card_json: string;
  status: "pending" | "approved" | "denied" | "expired" | "cancelled" | "replaced" | "consumed";
  decided_by: string | null;
  note: string | null;
  consumed_by_step: string | null;
  created_at: number;
  decided_at: number | null;
  expires_at: number;
};
export type AuditRow = {
  n: number;
  tenant_id: string;
  workspace_id: string;
  at: number;
  session_id: string | null;
  run_id: string | null;
  step_id: string | null;
  phase: "intent" | "outcome" | "denied" | "decision";
  tool: string;
  targets_hmac: string | null;
  args_hmac: string | null;
  labels: string | null;
  decision: string | null;
  rule_id: string | null;
  approval_id: string | null;
  outcome: string | null;
};
export type SpendRow = {
  id: string;
  tenant_id: string;
  workspace_id: string;
  root_run_id: string;
  run_id: string;
  day: string;
  input_nano: number;
  reserved_nano: number;
  actual_nano: number | null;
  status: "open" | "settled" | "estimated";
  at: number;
};
export type ScheduleRow = {
  id: string;
  tenant_id: string;
  workspace_id: string;
  agent_id: string;
  title: string;
  task: string;
  cron: string | null;
  time_zone: string;
  only_if_changed_json: string;
  untrusted: number;
  next_run_at: number | null;
  enabled: number;
  created_at: number;
};
export type OccurrenceRow = {
  schedule_id: string;
  scheduled_for: number;
  tenant_id: string;
  workspace_id: string;
  outcome: string;
  run_id: string | null;
  hash: string | null;
};
export type FileOriginRow = {
  tenant_id: string;
  workspace_id: string;
  path: string;
  sha: string;
  untrusted: number;
  mail: number;
};
export type ForgetJobRow = {
  id: string;
  workspace_id: string;
  text: string;
  subject: string;
  terms_json: string;
  redact: number;
};
export type RemoveJobRow = {
  id: string;
  steps_json: string;
};
export type SessionUrlRow = {
  session_id: string;
  url: string;
  typed: number;
};
export type GmailRow = {
  workspace_id: string;
  address: string;
  status: "connected" | "expired";
  connected_at: number;
};
export type MailSeenRow = {
  session_id: string;
  id: string;
  title: string;
};
export type SiteFetchRow = {
  session_id: string;
  site: string;
  n: number;
};
export type Tables = {
  workspace: WorkspaceRow;
  agent: AgentRow;
  session: SessionRow;
  run: RunRow;
  step: StepRow;
  message: MessageRow;
  event: EventRow;
  task: TaskRow;
  memory: MemoryRow;
  skill: SkillRow;
  skill_use: SkillUseRow;
  approval: ApprovalRow;
  audit: AuditRow;
  spend: SpendRow;
  schedule: ScheduleRow;
  occurrence: OccurrenceRow;
  file_origin: FileOriginRow;
  forget_job: ForgetJobRow;
  remove_job: RemoveJobRow;
  session_url: SessionUrlRow;
  gmail: GmailRow;
  mail_seen: MailSeenRow;
  site_fetch: SiteFetchRow;
};

/** An action the model asked for. Unlike a model call, it always has a tool, and it is read together with its conversation. */
export type ToolStep = StepRow &
  Pick<RunRow, "session_id"> & {
    kind: "tool";
    tool: string;
    tool_call_id: string;
    input_json: string;
  };

/** What insert() accepts: only real columns, with true or false allowed where 0 or 1 is stored. */
export type Insert<R> = { [C in keyof R]?: R[C] | (number extends R[C] ? boolean : never) };
