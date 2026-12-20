/** Zirma core: the world's event log, recoverable runs, notices and commands.
 * Moved out of Robin's extension/robin/alfred-core; it knows nothing about
 * HTTP, pages, engines or any particular module.
 */
export { openWorld, type Migration, type World } from "./world.ts";
export { ASSISTANT_ACTOR, type AssistantActor } from "./actor.ts";
export { CORE_MIGRATIONS, ACTORS, RUN_STATES, UNFINISHED_RUN_STATES, NOTICE_STATES, PROPOSAL_STATES } from "./schema.ts";
export { withCoreContext, withDefaultActor, coreContext, actingRun, type Actor, type CoreContext } from "./context.ts";
export { newId } from "./ids.ts";
export {
  AREA_COLOURS, SAMPLE_AREAS, listAreas, isArea, areaName, describeAreas, unknownArea, addArea, updateArea, moveArea, deleteAreaRow, AreaError,
  type Area, type AreaColour,
} from "./areas.ts";
export {
  addPreference, describePreferences, listPreferences, removePreference, updatePreference, PreferenceError, MAX_PREFERENCE, MAX_PREFERENCES,
  type Preference,
} from "./preferences.ts";
export {
  recordDomainEvent, changedFields, listEvents, eventsAbout, latestEventSeq, onEvents, lastChanges, lastChangesOf, listRunReceipts, listRunActivity, RunLeaseLostError,
  type CoreEvent, type EventInput, type EventQuery,
} from "./events.ts";
export {
  submitRun, claimNextRun, heartbeatRun, finishRun, requestCancel, resumeRun, sweepRuns, interruptOrphanedRuns,
  attemptDay, getRun, isRunUnfinished, runState, listRuns, conversationRuns, listAutomationRuns, conversationBefore, againRun, useVersion, runAfter, runBranches, againable, versionsOf, RunError, RUN_LEASE_MS, openRequest, answerRequest, runAnswers, PERMISSION_ANSWERS,
  type Run, type RunOutcome, type RunRequest, type RunState, type SubmitRunInput, type ViewContext, type Scope, type BroughtLink, BROUGHT_LINKS, conversationLinks, SCOPE_PAGES, runScope, viewContext,
} from "./runs.ts";
export {
  getConversation, setArchivePlan, requireOpenSession, markConversationReplyRead, listConversations, listArchivedConversations, updateConversation, startSession, isSession, runInSession, sessionIds, sessionEvent, titleFrom, untitledExchange, cleanTitle, ConversationError, CONVERSATION_ID, CONVERSATION_MODEL, THINKING_LEVELS,
  sessionRoot, recordCommit, recordPublished, SPEEDS,
  type Conversation, type ThinkingLevel, type SessionWorktree, type Speed,
} from "./conversations.ts";
export { actingTurn, conversationsAbout, followRefs, recordRef, refOf, REF_HOWS, type RefHow, type ThingConversation } from "./refs.ts";
export { setWhole, wholeOf, wholesOf, partsOf, dropParts, PartError, type Part } from "./parts.ts";
export { searchChats, readChat, firstTurn, conversationWords, recallTerms, RECALL_LIMIT, type ChatHit, type ChatLine, type ChatPart, type ChatTurn } from "./recall.ts";
export { saidHere, userSaid, plainSaid, QUOTE_MIN, type SaidHere } from "./said.ts";
export {
  listNotices, undeliveredNotices, isOpen, claimNotice, releaseNotice, presentNotice, acknowledgeNotice, createNotice, NoticeStateError, WELCOME_HOLDER,
  type Notice, type NoticeState,
} from "./notices.ts";
export { runCommand, commandReplay, onCommands, CommandConflictError } from "./commands.ts";
export { attends, decide, noticeClass, ATTENTION, NOTICE_CLASSES, type AttentionPolicy, type Decision, type NoticeClass, type Outlet } from "./attention.ts";
export {
  reportPresence, isReturn, PRESENCE_KINDS, RETURN_AFTER_MS, AWAY_RETURN_MS,
  type AwayDigest, type PresenceKind, type PresenceOptions, type PresenceResult,
} from "./presence.ts";
export { ENGINE_FAILURES, EngineError, isEngineFailure, type EngineFailure } from "./executor.ts";
export {
  executeNextRun, createRunDrain,
  type EngineModel, type EnginePort, type EngineRequest, type EngineTool, type ExecuteOptions, type RunDrain, type TurnUsage, type LiveUpdate, type RunDoing, type RunProfile, type RunTool, type RunToolContext, type Workspace, type Attachment,
} from "./executor.ts";
export {
  createExternalGate, decideCall, readOnlyByHints, realPath, insideOf, englishGateWords, GATE_TELL,
  type CallDecision, type ExternalCall, type ExternalGate, type ExternalResult, type ExternalVerdict, type GateDeps, type GateQuestion,
  type GateRequest, type GateStep, type GateWords, type Situation, type ToolHints,
} from "./gate.ts";
export { keepRunSources, readRunSources, splitAnswer, SOURCE_LIMITS, type SourceEntry, type ToolAnswer, type ToolSources } from "./run-sources.ts";
export { localDate, localTime, localStamp, pad2, type Instant } from "./time.ts";
export {
  openProposal, sameProposal, refusedSteps, getProposal, proposalsOf, type ProposalInTalk, listOpenProposals, acceptProposal, acceptedSteps, declineProposal, supersedeProposal, markRevising, amendProposal, expireProposals, withdrawProposals, ProposalStateError, PROPOSAL_TTL_MS,
  type Proposal, type ProposalState, type ProposalStep,
} from "./proposals.ts";
export { getSettings, updateSettings, userLocale, savedLocale, localeOf, LOCALES, LOCALE_TAGS, localeTag, acceptLanguage, SettingsError, MAX_VOICE_WORDS, DEFAULT_ASSISTANT_NAME, assistantNameOf, dropCharacter, mailRemindersOn, EVENT_REMINDER_MINUTES, TODO_REMINDER_MINUTES, MAX_REMINDER_SENDERS, type ReminderSettings, type Locale, type PageLayout, type UserSettings, type VoiceSettings } from "./settings.ts";
export {
  createAutomation, updateAutomation, deleteAutomation, getAutomation, listAutomations, fireDueAutomations, runAutomationNow, ensureTemplates, firingContext,
  latestSlot, nextSlot, automationName, automationGoal, AutomationError, AUTOMATION_TEMPLATES, CATCH_UP_MS,
  type Automation, type AutomationView, type AutomationTemplate, type AutomationPatch, type NewAutomation, type Schedule,
} from "./automations.ts";
export { RETRY_AFTER_MS, FAILED_STREAK, scheduledAttempt } from "./automation-retries.ts";
export { listProjects, getProject, findProject, addProject, createProject, defaultProjectParent, newProjectFolder, discardProjectFolder, trustProject, removeProject, ProjectError, type ProjectErrorCode, PROJECT_ID, SESSION_MODES, type Project, type SessionMode } from "./projects.ts";
export { listDevices, pairDevice, deviceForToken, revokeDevice, requestDevAccess, setDeviceScope, hashToken, DeviceError, DEVICE_KINDS, DEVICE_SCOPES, type Device, type DeviceKind, type DeviceScope } from "./devices.ts";
export {
  addFile, getFile, listRunFiles, dropUnattachedFiles, fileName, FileError, FILE_KINDS, FILE_ID, MAX_FILES_PER_RUN, type FileInfo, type FileKind,
} from "./files.ts";
export { simpleCommand, commandAllowed, normalizeCommand, listCommandGrants, grantCommand, revokeCommand, type CommandGrant } from "./shell.ts";
export { defaultSecretStore, fileStore, keychainStore, type SecretStore } from "./secrets.ts";
export { readJsonFile } from "./json-file.ts";
export { adoptLegacyEnv, carryingOver, LEGACY_NAMES, legacyKeychainServices } from "./legacy.ts";
export { currentStage, stageDataDir, dataDirFor, portFor, keychainServiceFor, agentLabelFor, checkStage, type Stage } from "./stage.ts";
export { tidyWorld, OUTPUT_DAYS, COMMAND_DAYS, type Upkeep } from "./upkeep.ts";
export {
  enqueueOutbound, claimOutbound, finishOutbound, retryOutbound, interruptOutbound, getOutbound, listOutbound, OUTBOUND_STATES, OUTBOUND_MAX_ATTEMPTS,
  type Outbound, type OutboundState,
} from "./outbound.ts";
export { planReminders, localInstant, eventKey, todoKey, mailKey, MAIL_FRESH_MS, type ReminderBatch, type ReminderEvent, type ReminderItem, type ReminderMail, type ReminderPlan, type ReminderTodo } from "./reminders.ts";
export { remindersTold, tellReminders } from "./reminder-notices.ts";
