/** Zirma core: the world's event log, recoverable runs, notices and commands.
 * Moved out of Robin's extension/robin/alfred-core; it knows nothing about
 * HTTP, pages, engines or any particular module.
 */
export { openWorld, type Migration, type World, type WorldOptions } from "./world.ts";
/** What the core keeps that devices see too is declared in @zirma/protocol; the core speaks in those types. */
export {
  ASSISTANT_ACTOR, ACTORS, RUN_STATES, NOTICE_STATES, NOTICE_CLASSES, PROPOSAL_STATES, AREA_COLOURS, REF_HOWS, THINKING_LEVELS, SPEEDS, LOCALES,
  SESSION_MODES, DEVICE_KINDS, DEVICE_SCOPES, FILE_KINDS, AUTOMATION_TEMPLATES, EVENT_REMINDER_MINUTES, TODO_REMINDER_MINUTES,
  type AssistantActor, type Actor, type CoreEvent, type RunState, type RunOutcome, type RunRequest, type ViewContext, type Scope, type BroughtLink,
  type ThinkingLevel, type Speed, type RefHow, type ThingConversation, type NoticeState, type NoticeClass, type AwayDigest, type EngineModel,
  type RunDoing, type Proposal, type ProposalState, type ProposalStep, type Locale, type ReminderSettings, type VoiceSettings, type PageLayout,
  type ReminderItem, type Area, type AreaColour, type Preference, type AutomationTemplate, type Schedule, type SessionMode, type DeviceKind,
  type DeviceScope, type FileInfo, type FileKind,
} from "@zirma/protocol";
export { CORE_MIGRATIONS } from "./schema.ts";
export { inPhase, statesIn } from "./run-phase.ts";
export { runIs, type RunGroup, type RunPhase } from "@zirma/protocol";
export { REFUSAL_CODES, type RefusalCode } from "@zirma/protocol";
export { withCoreContext, withDefaultActor, coreContext, actingRun, type CoreContext } from "./context.ts";
export { newId } from "./ids.ts";
export {
  SAMPLE_AREAS, listAreas, isArea, areaName, describeAreas, unknownArea, addArea, updateArea, moveArea, deleteAreaRow, AreaError,
} from "./areas.ts";
export {
  addPreference, describePreferences, listPreferences, removePreference, updatePreference, PreferenceError, MAX_PREFERENCE, MAX_PREFERENCES,
} from "./preferences.ts";
export {
  recordDomainEvent, changedFields, listEvents, eventsAbout, latestEventSeq, onEvents, lastChanges, lastChangesOf, listRunReceipts, listRunActivity, RunLeaseLostError,
  type EventInput, type EventQuery,
} from "./events.ts";
export {
  submitRun, claimNextRun, heartbeatRun, finishRun, requestCancel, resumeRun, sweepRuns, interruptOrphanedRuns,
  attemptDay, getRun, isRunUnfinished, runState, listRuns, conversationRuns, listAutomationRuns, conversationBefore, againRun, useVersion, runAfter, runBranches, againable, versionsOf, RunError, RUN_LEASE_MS, openRequest, answerRequest, runAnswers, PERMISSION_ANSWERS,
  type Run, type SubmitRunInput, BROUGHT_LINKS, conversationLinks, SCOPE_PAGES, runScope, viewContext,
} from "./runs.ts";
export {
  getConversation, setArchivePlan, requireOpenSession, markConversationReplyRead, listConversations, listArchivedConversations, updateConversation, startSession, isSession, runInSession, sessionIds, sessionEvent, titleFrom, untitledExchange, cleanTitle, ConversationError, CONVERSATION_ID, CONVERSATION_MODEL,
  sessionRoot, recordCommit, recordPublished,
  type Conversation, type SessionWorktree,
} from "./conversations.ts";
export { actingTurn, conversationsAbout, followRefs, recordRef, refOf } from "./refs.ts";
export { setWhole, wholeOf, wholesOf, partsOf, dropParts, PartError, type Part } from "./parts.ts";
export {
  searchChats, readChat, readTurn, recentSessions, firstTurn, conversationWords, recallTerms, RECALL_LIMIT, type ChatHit, type ChatLine, type ChatPart, type ChatTurn,
  type Recallable, type SessionStand, type TurnPiece,
} from "./recall.ts";
export { saidHere, whenSaid, plainSaid, QUOTE_MIN, type SaidHere } from "./said.ts";
export {
  listNotices, undeliveredNotices, isOpen, claimNotice, releaseNotice, presentNotice, acknowledgeNotice, createNotice, NoticeStateError, WELCOME_HOLDER,
  type Notice,
} from "./notices.ts";
export { runCommand, commandReplay, onCommands, CommandConflictError } from "./commands.ts";
export { attends, decide, noticeClass, ATTENTION, type AttentionPolicy, type Decision, type Outlet } from "./attention.ts";
export {
  reportPresence, isReturn, PRESENCE_KINDS, RETURN_AFTER_MS, AWAY_RETURN_MS,
  type PresenceKind, type PresenceOptions, type PresenceResult,
} from "./presence.ts";
export { ENGINE_FAILURES, EngineError, isEngineFailure, type EngineFailure } from "./executor.ts";
export {
  executeNextRun, createRunDrain, offeredTools, bareTurn,
  type EnginePort, type EngineRequest, type EngineTool, type ExecuteOptions, type TurnFacts, type TurnPlace, type TurnPrompt, type RunDrain, type TurnUsage, type LiveUpdate, type RunProfile, type RunTool, type RunToolContext, type Workspace, type Attachment,
} from "./executor.ts";
export {
  createExternalGate, decideCall, readOnlyByHints, realPath, insideOf, sensitivePath, englishGateWords, GATE_TELL,
  type CallDecision, type ExternalCall, type ExternalGate, type ExternalResult, type ExternalVerdict, type GateDeps, type GateQuestion,
  type GateRequest, type GateStep, type GateWords, type Situation, type ToolHints,
} from "./gate.ts";
export { keepRunSources, readRunSources, splitAnswer, SOURCE_LIMITS, type SourceEntry, type ToolAnswer, type ToolSources } from "./run-sources.ts";
export { localDate, localTime, localStamp, pad2, type Instant } from "./time.ts";
export {
  openProposal, sameProposal, refusedSteps, getProposal, listOpenProposals, acceptProposal, declineProposal, supersedeProposal, markRevising, amendProposal, expireProposals, withdrawProposals, ProposalStateError, PROPOSAL_TTL_MS,
} from "./proposals.ts";
export { getSettings, updateSettings, userLocale, savedLocale, localeOf, LOCALE_TAGS, localeTag, acceptLanguage, SettingsError, MAX_VOICE_WORDS, DEFAULT_ASSISTANT_NAME, assistantNameOf, dropCharacter, mailRemindersOn, MAX_REMINDER_SENDERS, MAX_MAILBOX_NAMES, type UserSettings } from "./settings.ts";
export { defaultMailbox, mailboxNames } from "@zirma/protocol";
export {
  createAutomation, updateAutomation, deleteAutomation, getAutomation, listAutomations, fireDueAutomations, runAutomationNow, ensureTemplates, firingContext,
  latestSlot, nextSlot, automationName, automationGoal, AutomationError, CATCH_UP_MS,
  type Automation, type AutomationView, type AutomationPatch, type NewAutomation,
} from "./automations.ts";
export { RETRY_AFTER_MS, FAILED_STREAK, scheduledAttempt } from "./automation-retries.ts";
export { listProjects, getProject, findProject, addProject, createProject, defaultProjectParent, newProjectFolder, discardProjectFolder, trustProject, removeProject, ProjectError, type ProjectErrorCode, PROJECT_ID, type Project } from "./projects.ts";
export { listDevices, pairDevice, deviceForToken, revokeDevice, requestDevAccess, setDeviceScope, hashToken, DeviceError, type Device } from "./devices.ts";
export {
  addFile, getFile, listRunFiles, dropUnattachedFiles, fileName, FileError, FILE_ID, MAX_FILES_PER_RUN,
} from "./files.ts";
export { simpleCommand, commandAllowed, normalizeCommand, sessionPermissions, listCommandGrants, grantCommand, revokeCommand, type CommandGrant } from "./shell.ts";
export {
  listFolderGrants, grantFolder, listToolGrants, grantTool, revokeTool, forgetConnectorTools, toolKey, GrantError,
  type FolderGrant, type ToolGrant,
} from "./grants.ts";
export { defaultSecretStore, fileStore, keychainStore, type SecretStore } from "./secrets.ts";
export { readJsonFile } from "./json-file.ts";
export { adoptLegacyEnv, carryingOver, LEGACY_NAMES, legacyKeychainServices } from "./legacy.ts";
export { currentStage, dataDirNamed, stageDataDir, zirmaDataDirs, dataDirFor, portFor, keychainServiceFor, agentLabelFor, checkStage, type Stage } from "./stage.ts";
export { tidyWorld, OUTPUT_DAYS, COMMAND_DAYS, type Upkeep } from "./upkeep.ts";
export { thoughtRecord, THOUGHT_CHARS, type EngineThought } from "./thoughts.ts";
export {
  carryTicket, closeTicket, doneTicket, getTicket, latestTicket, openTicket, retryAt, ticketOf, RETRY_MS, RETRY_SLOW_MS, SLOW_AFTER, TICKET_DAYS, TICKET_KEY,
  TICKET_ENDINGS, TICKET_STATES, type JobTicket, type TicketEnding, type TicketState,
} from "./job-tickets.ts";
export {
  enqueueOutbound, claimOutbound, finishOutbound, retryOutbound, interruptOutbound, getOutbound, listOutbound, OUTBOUND_STATES, OUTBOUND_MAX_ATTEMPTS,
  type Outbound, type OutboundState,
} from "./outbound.ts";
export { planReminders, localInstant, eventKey, todoKey, mailKey, MAIL_FRESH_MS, type ReminderBatch, type ReminderEvent, type ReminderMail, type ReminderPlan, type ReminderTodo } from "./reminders.ts";
export { remindersTold, tellReminders } from "./reminder-notices.ts";
