/* U4B2B-3D F1: recoverable, immutable word/sentence quiz saves.
 * Recovery drafts have a separate owner-scoped namespace. This module never
 * edits existing study storage, downloaded packs, or the offline outbox.
 * Legacy INSERT authorization remains the server's responsibility. F2E1a
 * uses the isolated F2D3A RPC contract for verified restricted online drafts.
 * This is not a production migration or an offline queue conversion.
 */
(function(root) {
  'use strict';
  const PREFIX = 'kg-chart-quiz-recovery-v1:';
  // Keep timed records separate so older builds can still open their F1 records.
  const TIMED_PREFIX = 'kg-chart-timed-quiz-recovery-v1:';
  const COLOUR_PREFIX = 'kg-chart-colour-quiz-recovery-v1:';
  const COLOUR_MODES = new Set(['phrase_to_picture', 'listen_to_picture', 'picture_to_phrase']);
  const COLOUR_KEYS = new Set(['phrase_id', 'selected_phrase_id', 'option_ids', 'answered_at']);
  const TABLES = { session: 'kg_chart_quiz_sessions', answers: 'kg_chart_quiz_answers' };
  const OPTIONAL = { session: ['quiz_level', 'difficulty'], answers: ['answer_text', 'answered_at'] };
  const SESSION_KEYS = new Set(['id', 'user_id', 'language_code', 'topic_id', 'quiz_type',
    'total_questions', 'correct_answers', 'completed_at', 'created_at', 'quiz_level', 'difficulty', 'time_spent_seconds']);
  const ANSWER_KEYS = new Set(['id', 'session_id', 'vocabulary_id', 'sentence_id',
    'selected_vocabulary_id', 'is_correct', 'answer_text', 'answered_at']);
  const QUIZ_TYPES = {
    word: ['native_to_image', 'image_to_native', 'devanagari_to_image', 'english_to_native',
      'listen_to_image', 'listen_to_native', 'word_builder', 'type_word'],
    sentence: ['sentence_to_meaning', 'meaning_to_sentence', 'build_sentence'],
    typing: ['typing_copy', 'typing_recall'],
    speaking: ['speak_lines', 'speak_paragraph'],
    colour: ['colour_phrase'],
  };
  const inFlight = new Map();
  const ATOMIC_LIMIT = 500;
  const ATOMIC_RPC = 'kg_chart_f2_save_recovery_quiz';
  const MANAGED_WORD_CONTRACT = 'ol1b-word-v1';
  const copy = value => JSON.parse(JSON.stringify(value));
  const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const owns = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
  const text = (value, max = 200) => typeof value === 'string' && value.length > 0 &&
    value.length <= max && !/[\u0000-\u001f]/.test(value);
  const timestamp = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
  const keysAllowed = (value, allowed) => Object.keys(value).every(key => allowed.has(key));
  const fail = (message, code, status = 'pending') => Object.assign(new Error(message), { code, status });
  const invalid = () => fail('This quiz recovery record is invalid. It has been retained without uploading.',
    'KG_QUIZ_INVALID_DRAFT', 'blocked');
  const colour = kind => kind === 'colour';
  const timed = kind => kind === 'typing' || kind === 'speaking' || colour(kind);
  const prefixFor = kind => colour(kind) ? COLOUR_PREFIX : timed(kind) ? TIMED_PREFIX : PREFIX;
  const ownerPrefix = (ownerId, prefix = PREFIX) => prefix + encodeURIComponent(ownerId) + ':';
  const draftKey = draft => ownerPrefix(draft.ownerId, prefixFor(draft.kind)) + encodeURIComponent(draft.id);
  const phraseId = value => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
  const tally = (kind, answers) => answers.filter(answer => colour(kind)
    ? answer.phrase_id === answer.selected_phrase_id : kind === 'typing'
      ? answer.selected_vocabulary_id != null : answer.is_correct).length;
  const validSeconds = value => Number.isSafeInteger(value) && value >= 0 && value <= 2147483647;

  // Local-only authorization provenance. The F2D3A wire envelope stays v1.
  // Never assign a newer revision to already recorded work.
  function captureContext(policy) {
    if (policy?.state === 'legacy') return { mode: 'legacy' };
    if (policy?.state === 'restricted' && Number.isSafeInteger(policy.revision) && policy.revision > 0) {
      // Unknown transport identities are never interpreted as F2.
      if (policy.quizSaveContract !== undefined && policy.quizSaveContract !== MANAGED_WORD_CONTRACT)
        return { mode: 'unverified' };
      return { mode: 'restricted', revision: policy.revision,
        ...(policy.quizSaveContract === MANAGED_WORD_CONTRACT ? { contract: MANAGED_WORD_CONTRACT } : {}) };
    }
    return { mode: 'unverified' };
  }
  function validContext(value) {
    if (!record(value)) return false;
    if (value.mode === 'restricted') return (Object.keys(value).length === 2 && !owns(value,'contract') ||
        Object.keys(value).length === 3 && value.contract === MANAGED_WORD_CONTRACT) &&
      Number.isSafeInteger(value.revision) && value.revision > 0;
    return ['legacy', 'unverified'].includes(value.mode) && Object.keys(value).length === 1;
  }
  function sameContext(left, right) {
    return left?.mode === right?.mode && left?.revision === right?.revision && left?.contract === right?.contract &&
      (left === undefined) === (right === undefined);
  }

  function validateDraft(draft) {
    if (!record(draft) || draft.version !== 1 || !text(draft.id) || !text(draft.ownerId) ||
        !text(draft.languageCode, 32) || !owns(QUIZ_TYPES, draft.kind) || typeof draft.sealed !== 'boolean' ||
        !record(draft.session) || !keysAllowed(draft.session, SESSION_KEYS) ||
        !Array.isArray(draft.answers) || !record(draft.omittedColumns)) throw invalid();
    if (owns(draft, 'saveContext') && !validContext(draft.saveContext)) throw invalid();
    const session = draft.session;
    if (session.id !== draft.id || session.user_id !== draft.ownerId ||
        session.language_code !== draft.languageCode || !QUIZ_TYPES[draft.kind].includes(session.quiz_type) ||
        !(session.topic_id == null || text(session.topic_id, 200)) ||
        !Number.isSafeInteger(session.total_questions) || !Number.isSafeInteger(session.correct_answers) ||
        !timestamp(session.completed_at) || !timestamp(session.created_at) ||
        (session.quiz_level != null && !['copy', 'dev', 'memory'].includes(session.quiz_level)) ||
        (session.difficulty != null && !Number.isSafeInteger(session.difficulty))) throw invalid();
    if (timed(draft.kind) ? (!validSeconds(session.time_spent_seconds) || session.quiz_level != null ||
        session.difficulty != null || Date.parse(session.completed_at) < Date.parse(session.created_at)) :
        owns(session, 'time_spent_seconds')) throw invalid();
    if (colour(draft.kind)) {
      if (!COLOUR_MODES.has(draft.colourMode) || session.topic_id !== null ||
          owns(session, 'quiz_level') || owns(session, 'difficulty')) throw invalid();
    } else if (owns(draft, 'colourMode')) throw invalid();
    for (const type of ['session', 'answers']) {
      const omitted = draft.omittedColumns[type];
      if (!Array.isArray(omitted) || new Set(omitted).size !== omitted.length ||
          omitted.some(column => !OPTIONAL[type].includes(column)) ||
          (colour(draft.kind) && omitted.length)) throw invalid();
    }
    const ids = new Set();
    for (const answer of draft.answers) {
      if (colour(draft.kind)) {
        // These are the actual ordered phrase choices, not vocabulary answers.
        if (!record(answer) || !keysAllowed(answer, COLOUR_KEYS) ||
            !phraseId(answer.phrase_id) || !phraseId(answer.selected_phrase_id) ||
            ids.has(answer.phrase_id) || !Array.isArray(answer.option_ids) ||
            answer.option_ids.length < 1 || answer.option_ids.length > 4 ||
            !answer.option_ids.every(phraseId) ||
            new Set(answer.option_ids).size !== answer.option_ids.length ||
            !answer.option_ids.includes(answer.phrase_id) ||
            !answer.option_ids.includes(answer.selected_phrase_id) ||
            !timestamp(answer.answered_at) ||
            Date.parse(answer.answered_at) < Date.parse(session.created_at) ||
            Date.parse(answer.answered_at) > Date.parse(session.completed_at)) throw invalid();
        ids.add(answer.phrase_id);
        continue;
      }
      if (!record(answer) || !keysAllowed(answer, ANSWER_KEYS) || !text(answer.id) ||
          answer.id === draft.id || ids.has(answer.id) || answer.session_id !== draft.id ||
          typeof answer.is_correct !== 'boolean' || !timestamp(answer.answered_at) ||
          !(answer.selected_vocabulary_id == null || text(answer.selected_vocabulary_id)) ||
          !(answer.answer_text == null || typeof answer.answer_text === 'string')) throw invalid();
      // A sentence's identity is never an optional compatibility field.
      const word = text(answer.vocabulary_id), sentence = text(answer.sentence_id);
      if (word === sentence || (!word && answer.vocabulary_id != null) ||
          (!sentence && answer.sentence_id != null) ||
          (draft.kind === 'word' ? !word : draft.kind === 'sentence' || draft.kind === 'speaking' ? !sentence : false)) throw invalid();
      if (draft.kind === 'typing') {
        const target = word ? answer.vocabulary_id : answer.sentence_id;
        const finished = answer.selected_vocabulary_id != null;
        if ((finished && answer.selected_vocabulary_id !== target) || (answer.is_correct && !finished) ||
            (session.quiz_type === 'typing_recall' && answer.is_correct !== finished)) throw invalid();
      }
      if (draft.kind === 'speaking' && (answer.selected_vocabulary_id != null || answer.answer_text != null)) throw invalid();
      ids.add(answer.id);
    }
    if (session.total_questions !== draft.answers.length || session.correct_answers !==
        tally(draft.kind, draft.answers)) throw invalid();
    return draft;
  }

  function samePayload(left, right) {
    return record(left) && record(right) && left.id === right.id && left.ownerId === right.ownerId &&
      left.languageCode === right.languageCode && left.kind === right.kind &&
      left.colourMode === right.colourMode &&
      sameContext(left.saveContext, right.saveContext) &&
      JSON.stringify(left.session) === JSON.stringify(right.session) &&
      JSON.stringify(left.answers) === JSON.stringify(right.answers);
  }

  function createStore({ storage, uuid = () => root.crypto.randomUUID(), now = () => new Date().toISOString() } = {}) {
    const target = storage || root.localStorage;
    const storageError = error => fail('Quiz recovery could not be saved on this device. Keep this page open and retry. ' +
      (error?.message || ''), 'KG_QUIZ_STORAGE', 'storage-error');
    const read = key => {
      const raw = target.getItem(key);
      if (raw === null) return null;
      const draft = validateDraft(JSON.parse(raw));
      if (draftKey(draft) !== key) throw invalid();
      return draft;
    };
    return {
      start({ ownerId, languageCode, kind, session, saveContext, colourMode }) {
        const at = now(), id = uuid();
        const draft = {
          version: 1, id, ownerId, languageCode, kind,
          session: { ...session, id, user_id: ownerId, language_code: languageCode,
            total_questions: 0, correct_answers: 0, created_at: at, completed_at: at },
          answers: [], sealed: false, omittedColumns: { session: [], answers: [] },
          ...(saveContext === undefined ? {} : { saveContext: copy(saveContext) }),
          ...(colourMode === undefined ? {} : { colourMode }),
        };
        return validateDraft(copy(draft));
      },
      append(draft, answer, seconds) {
        validateDraft(draft);
        if (draft.sealed) throw fail('This quiz has already entered saving. Its recorded answers cannot be changed.',
          'KG_QUIZ_SEALED', 'blocked');
        const next = copy(draft);
        const row = colour(draft.kind)
          ? { ...copy(answer), answered_at: answer.answered_at || now() }
          : { ...answer, id: uuid(), session_id: draft.id, answered_at: answer.answered_at || now() };
        next.answers.push(row);
        next.session.total_questions = next.answers.length;
        next.session.correct_answers = tally(draft.kind, next.answers);
        next.session.completed_at = row.answered_at;
        if (timed(draft.kind)) {
          if (!validSeconds(seconds)) throw invalid();
          next.session.time_spent_seconds = Math.max(next.session.time_spent_seconds, seconds);
        }
        return validateDraft(copy(next));
      },
      finishTiming(draft, seconds) {
        validateDraft(draft);
        if (!timed(draft.kind) || draft.sealed || !validSeconds(seconds)) throw invalid();
        const next = copy(draft);
        next.session.time_spent_seconds = Math.max(next.session.time_spent_seconds, seconds);
        next.session.completed_at = new Date(Math.max(Date.parse(next.session.completed_at), Date.parse(now()))).toISOString();
        return validateDraft(next);
      },
      write(draft) {
        validateDraft(draft);
        try {
          const key = draftKey(draft), prior = read(key);
          // A stale component/tab must not replace a frozen request with a
          // different score or set of answers while that request is in flight.
          if (prior && (!sameContext(prior.saveContext, draft.saveContext) ||
              (colour(draft.kind) && (prior.colourMode !== draft.colourMode ||
                prior.session.created_at !== draft.session.created_at ||
                prior.session.time_spent_seconds > draft.session.time_spent_seconds ||
                prior.answers.length > draft.answers.length ||
                prior.answers.some((row, i) => JSON.stringify(row) !== JSON.stringify(draft.answers[i])))) ||
              (prior.sealed && (!draft.sealed || !samePayload(prior, draft)))))
            throw fail('Another save has already frozen this quiz. The existing recovery copy was preserved.',
              'KG_QUIZ_DRAFT_CONFLICT', 'storage-error');
          target.setItem(key, JSON.stringify(draft));
          return copy(draft);
        } catch (error) { throw storageError(error); }
      },
      list(ownerId, languageCode, kind) {
        if (!text(ownerId)) return [];
        try {
          const drafts = [], prefixes = kind == null ? [PREFIX, TIMED_PREFIX, COLOUR_PREFIX].map(prefix => ownerPrefix(ownerId, prefix))
            : [ownerPrefix(ownerId, prefixFor(kind))];
          for (let index = 0; index < target.length; index++) {
            const key = target.key(index);
            if (typeof key !== 'string' || !prefixes.some(prefix => key.startsWith(prefix))) continue;
            const draft = read(key);
            if (!draft || draft.ownerId !== ownerId) throw invalid();
            if ((languageCode == null || draft.languageCode === languageCode) &&
                (kind == null || draft.kind === kind)) drafts.push(draft);
          }
          return drafts.sort((a, b) => Date.parse(b.session.completed_at) - Date.parse(a.session.completed_at));
        } catch (error) { throw storageError(error); }
      },
      remove(draft) {
        validateDraft(draft);
        try {
          const key = draftKey(draft), prior = read(key);
          if (prior && !samePayload(prior, draft)) throw invalid();
          target.removeItem(key);
        } catch (error) { throw storageError(error); }
      },
    };
  }

  function sameField(type, key, saved, expected) {
    if ((type === 'session' && ['created_at', 'completed_at'].includes(key)) ||
        (type === 'answers' && key === 'answered_at')) {
      return timestamp(saved) && timestamp(expected) && Date.parse(saved) === Date.parse(expected);
    }
    return JSON.stringify(saved ?? null) === JSON.stringify(expected ?? null);
  }

  function assertRows(type, expected, actual) {
    const rows = actual == null ? [] : Array.isArray(actual) ? actual : [actual];
    if (rows.length !== expected.length || new Set(rows.map(row => row?.id)).size !== rows.length)
      throw fail('The server did not confirm every quiz record. Your recovery copy is retained.', 'KG_QUIZ_UNCONFIRMED');
    for (const row of expected) {
      const saved = rows.find(value => value?.id === row.id);
      if (!saved || Object.entries(row).some(([key, value]) => !sameField(type, key, saved[key], value)))
        throw fail('A saved quiz record does not match this attempt. Your recovery copy is retained.', 'KG_QUIZ_ACK_MISMATCH');
    }
    return rows;
  }

  function permissionDenied(error) {
    return error?.status === 'blocked' || [401, 403].includes(error?.status) ||
      ['42501', 'PGRST301', 'PGRST302', 'KG_OFFLINE_ACCESS_PENDING', 'KG_RESTRICTED_PACK_NOT_READY',
        'KG_QUIZ_ACCOUNT_CHANGED'].includes(error?.code);
  }

  function missingOptionalColumn(error, type, rows) {
    if (!['PGRST204', '42703'].includes(error?.code)) return null;
    const message = String(error.message || '');
    const table = message.match(/\b(?:column\s+of|of\s+relation)\s+['"]([^'"]+)['"]/i)?.[1];
    // A trigger or unrelated relation may mention the same field name. Its
    // error is not evidence that this requested table lacks that column.
    if ((table && table !== TABLES[type]) || (error.code === 'PGRST204' && !table)) return null;
    return OPTIONAL[type].find(column => rows.some(row => owns(row, column)) && (
      new RegExp("could not find (?:the )?['\"]" + column + "['\"] column\\b", 'i').test(message) ||
      new RegExp('\\bcolumn\\s+(?:[\\w]+\\.)?["\x27]?' + column +
        '["\x27]?(?:\\s+of\\s+relation\\s+["\x27][^"\x27]+["\x27])?\\s+does not exist\\b', 'i').test(message)
    )) || null;
  }

  async function performSave({ client, draft: supplied, store, getAccess, offlineClient = false, managedWordSave }) {
    let draft = supplied;
    let destination = 'server';
    const denied = error => fail('Quiz saving is not currently permitted for this account. Your recovery copy is retained.',
      error?.code || 'KG_QUIZ_PERMISSION_DENIED', 'blocked');
    const assertOwner = async () => {
      const result = await client.auth.getSession();
      if (result?.error) {
        if (permissionDenied(result.error)) throw denied(result.error);
        throw result.error;
      }
      if (result?.data?.session?.user?.id !== draft.ownerId)
        throw fail('The signed-in account changed. This quiz remains with its original account.',
          'KG_QUIZ_ACCOUNT_CHANGED', 'blocked');
    };
    const asOwner = async operation => {
      await assertOwner();
      let result, thrown;
      try { result = await operation(); } catch (error) { thrown = error; }
      await assertOwner();
      if (thrown) throw thrown;
      if (result?.saveDestination === 'device') destination = 'device';
      return result;
    };
    const blocked = (message, code) => fail(message, code, 'blocked');
    const checkRoute = () => {
      // Older callers/tests without an access callback retain the legacy F1
      // contract. An actual restricted draft requires explicit verified scope.
      const current = captureContext(getAccess ? getAccess() : { state: 'legacy' });
      const original = draft.saveContext;
      if (current.mode === 'unverified' || original?.mode === 'unverified')
        throw blocked('Quiz permission provenance is unavailable. The original answers are retained.', 'KG_QUIZ_ACCESS_UNVERIFIED');
      if (current.mode === 'restricted' || original?.mode === 'restricted') {
        if (current.mode !== 'restricted' || original?.mode !== 'restricted')
          throw blocked('This quiz has no matching original restricted permission revision. It requires reconciliation.', 'KG_QUIZ_CONTEXT_REQUIRED');
        if (original.revision !== current.revision)
          throw blocked('Permissions changed since this quiz began. The original revision and answers are retained.', 'KG_QUIZ_STALE_REVISION');
        if (original.contract !== current.contract)
          throw blocked('The original quiz save contract changed. The recovery copy is retained.', 'KG_QUIZ_CONTEXT_REQUIRED');
        if (offlineClient)
          throw blocked('Restricted offline quiz reconciliation is not available yet. The original answers are retained.', 'KG_QUIZ_OFFLINE_DEFERRED');
        return original.contract === MANAGED_WORD_CONTRACT ? 'managed-word' : 'atomic';
      }
      return 'legacy';
    };
    const saveAtomic = async () => {
      if (draft.answers.length > ATOMIC_LIMIT)
        throw blocked('This retained quiz exceeds the 500-answer atomic contract. It requires reconciliation, not splitting.', 'KG_QUIZ_ATOMIC_LIMIT');
      if (typeof client.rpc !== 'function')
        throw fail('Atomic quiz saving is unavailable. Your recovery copy is retained.', 'KG_QUIZ_RPC_UNAVAILABLE');
      const { saveContext, ...wireDraft } = copy(draft);
      const revision = saveContext.revision;
      const result = await asOwner(() => {
        if (checkRoute() !== 'atomic') throw blocked('Quiz save route changed.', 'KG_QUIZ_CONTEXT_REQUIRED');
        if (colour(draft.kind)) {
          return client.rpc('kg_chart_f2_save_colour_quiz', { p_expected_revision: revision,
            p_session: wireDraft.session, p_mode: wireDraft.colourMode, p_questions: wireDraft.answers });
        }
        if (timed(draft.kind)) {
          if (draft.kind === 'typing' && draft.answers.some(answer => !answer.vocabulary_id || answer.sentence_id != null))
            throw blocked('Restricted timed typing requires original word identities. This draft is retained.', 'KG_QUIZ_CONTEXT_REQUIRED');
          return client.rpc('kg_chart_f2_save_timed_quiz', { p_expected_revision: revision,
            p_session: wireDraft.session, p_answers: wireDraft.answers });
        }
        return client.rpc(ATOMIC_RPC, { p_expected_revision: revision, p_draft: wireDraft });
      });
      if (result?.error) {
        if (permissionDenied(result.error)) throw denied(result.error);
        if (result.error.code === '40001')
          throw blocked('The server rejected this original permission revision. The answers are retained.', 'KG_QUIZ_STALE_REVISION');
        throw result.error;
      }
      const receipt = result?.data;
      if (result?.saveDestination === 'device' || !record(receipt) ||
          receipt.session_id !== draft.id ||
          receipt[colour(draft.kind) ? 'question_count' : 'answer_count'] !== draft.answers.length ||
          (colour(draft.kind) && receipt.correct_answers !== draft.session.correct_answers) ||
          receipt.expected_revision !== revision || (timed(draft.kind) &&
            receipt.time_spent_seconds !== draft.session.time_spent_seconds))
        throw fail('The atomic server receipt did not confirm this quiz. Your recovery copy is retained.', 'KG_QUIZ_UNCONFIRMED');
      if (checkRoute() !== 'atomic') throw blocked('Quiz save route changed.', 'KG_QUIZ_CONTEXT_REQUIRED');
    };
    // The deployed OL1B managed contract differs from F2. Keep the capture
    // bound to its original contract and never silently fall back or rebase.
    const saveManagedWord = async () => {
      if (draft.kind !== 'word' || draft.answers.length > ATOMIC_LIMIT)
        throw blocked('This retained quiz is outside the managed word contract.', 'KG_QUIZ_ATOMIC_LIMIT');
      // OL1B does not currently accept quiz_level. Do not lose original
      // type_word metadata to make an otherwise incompatible save succeed.
      if (owns(draft.session, 'quiz_level'))
        throw blocked('The managed server must preserve this quiz level before saving. Your answers are retained.', 'KG_QUIZ_SCHEMA_REQUIRED');
      if (typeof managedWordSave !== 'function')
        throw blocked('The verified managed transport is unavailable. Your answers are retained.', 'KG_QUIZ_RPC_UNAVAILABLE');
      const {user_id, ...session} = copy(draft.session);
      const answers = draft.answers.map(({session_id, ...row}) => ({
        ...copy(row), created_at: row.answered_at
      }));
      const request = {p_expected_revision:draft.saveContext.revision,p_payload:{session,answers}};
      const receipt = await asOwner(() => {
        if (checkRoute() !== 'managed-word')
          throw blocked('Quiz save route changed.', 'KG_QUIZ_CONTEXT_REQUIRED');
        return managedWordSave(request);
      });
      if (!record(receipt) ||
          Object.keys(receipt).sort().join(',') !== 'answer_count,contract,permission_revision,progression_evidence,saved,session_id' ||
          receipt.contract !== 1 || receipt.session_id !== draft.id ||
          receipt.permission_revision !== request.p_expected_revision ||
          receipt.answer_count !== answers.length || receipt.saved !== true ||
          receipt.progression_evidence !== false)
        throw fail('The managed server receipt did not confirm this quiz. Your recovery copy is retained.', 'KG_QUIZ_UNCONFIRMED');
      if (checkRoute() !== 'managed-word')
        throw blocked('Quiz save route changed. The recovery copy is retained.', 'KG_QUIZ_CONTEXT_REQUIRED');
    };
    const payload = (type, rows) => rows.map(row => Object.fromEntries(Object.entries(row)
      .filter(([key]) => !draft.omittedColumns[type].includes(key))));
    const rememberOmission = (type, column) => {
      const next = copy(draft);
      if (!next.omittedColumns[type].includes(column)) next.omittedColumns[type].push(column);
      store.write(next); // Required before retry, including after a reopen.
      draft = next;
    };

    // A bulk INSERT is atomic. After a 23505, read every intended ID and
    // insert the missing subset together; never create new answers one by one.
    const insert = async (type, source, duplicatePass = 0) => {
      let rows = payload(type, source);
      for (let compatibilityPass = 0; compatibilityPass <= OPTIONAL[type].length; compatibilityPass++) {
        const result = await asOwner(() => client.from(TABLES[type])
          .insert(type === 'session' ? rows[0] : rows).select('*'));
        const error = result?.error;
        if (!error) { assertRows(type, rows, result?.data); return; }
        if (permissionDenied(error)) throw denied(error);
        const column = timed(draft.kind) ? null : missingOptionalColumn(error, type, rows);
        if (column) {
          rememberOmission(type, column);
          rows = payload(type, source);
          continue;
        }
        if (error.code !== '23505') throw error;
        let check;
        if (type === 'session') {
          check = await asOwner(() => client.from(TABLES.session).select('*')
            .eq('id', rows[0].id).eq('user_id', draft.ownerId).maybeSingle());
        } else {
          check = await asOwner(() => client.from(TABLES.answers).select('*')
            .in('id', rows.map(row => row.id)).eq('session_id', draft.id));
        }
        if (check?.error) throw permissionDenied(check.error) ? denied(check.error) : check.error;
        const found = check?.data == null ? [] : Array.isArray(check.data) ? check.data : [check.data];
        const existing = rows.filter(row => found.some(value => value?.id === row.id));
        assertRows(type, existing, found);
        const missing = rows.filter(row => !found.some(value => value?.id === row.id));
        if (!missing.length) return;
        if (type === 'session' || duplicatePass >= 1)
          throw fail('The existing quiz could not be confirmed. Your recovery copy is retained.', 'KG_QUIZ_UNCONFIRMED');
        await insert(type, source.filter(row => missing.some(value => value.id === row.id)), duplicatePass + 1);
        return;
      }
      throw fail('Quiz saving requires a compatible database schema. Your recovery copy is retained.', 'KG_QUIZ_SCHEMA_REQUIRED');
    };

    try {
      validateDraft(supplied);
      if (!supplied.answers.length) throw fail('There are no recorded quiz answers to save.', 'KG_QUIZ_EMPTY', 'blocked');
      draft = { ...copy(supplied), sealed: true };
      store.write(draft); // No request may begin until the complete immutable work is durable.
      const route = checkRoute();
      if (route === 'atomic') await saveAtomic();
      else if (route === 'managed-word') await saveManagedWord();
      else {
        await insert('session', [draft.session]);
        // Legacy schemas and the old offline outbox support only colour summaries.
        // Never misrepresent phrase evidence as ordinary vocabulary answers.
        if (!colour(draft.kind)) await insert('answers', draft.answers);
      }
      await assertOwner();
      if (checkRoute() !== route) throw blocked('Quiz save route changed. The recovery copy is retained.', 'KG_QUIZ_CONTEXT_REQUIRED');
      const status = destination === 'device' ? 'queued' : 'saved';
      const summaryOnly = colour(draft.kind) && route === 'legacy';
      try { store.remove(draft); }
      catch (_) {
        return { status, draft, ...(summaryOnly ? {summaryOnly:true} : {}), warning: 'Results were saved, but the recovery copy could not be removed. A later retry will reuse the same record IDs.' };
      }
      return { status, draft, ...(summaryOnly ? {summaryOnly:true} : {}) };
    } catch (error) {
      return { status: permissionDenied(error) ? 'blocked' : error?.status === 'storage-error' ? 'storage-error' : 'pending',
        draft, error: { code: error?.code || 'KG_QUIZ_SAVE_FAILED',
          message: error?.message || 'Quiz saving was not confirmed. Your recovery copy is retained.' } };
    }
  }

  function save(options = {}) {
    if (!record(options)) return Promise.resolve({ status: 'blocked', draft: null,
      error: { code: 'KG_QUIZ_INVALID_DRAFT', message: invalid().message } });
    const key = JSON.stringify([options?.draft?.ownerId, options?.draft?.id]);
    const current = inFlight.get(key);
    if (current) {
      if (current.client === options.client && current.managedWordSave === options.managedWordSave && samePayload(current.draft, options.draft)) return current.task;
      return Promise.resolve({ status: 'storage-error', draft: options.draft,
        error: { code: 'KG_QUIZ_INFLIGHT_CONFLICT', message:
          'A different set of answers for this quiz is already being saved. These changes are still on this page; keep it open.' } });
    }
    // Take an immutable comparison snapshot too: a caller mutating its
    // original object cannot make different work share a successful receipt.
    let snapshot;
    try { snapshot = copy(options.draft); } catch (_) { snapshot = options.draft; }
    const task = performSave(options).finally(() => { if (inFlight.get(key)?.task === task) inFlight.delete(key); });
    inFlight.set(key, { task, draft: snapshot, client: options.client, managedWordSave: options.managedWordSave });
    return task;
  }

  root.KGQuizSave = { createStore, save, validateDraft, sameField, missingOptionalColumn,
    captureContext, atomicLimit: ATOMIC_LIMIT, storagePrefix: PREFIX, timedStoragePrefix: TIMED_PREFIX, colourStoragePrefix: COLOUR_PREFIX };
})(typeof window !== 'undefined' ? window : globalThis);


// F2E2a: version-bound restricted rating recovery. This separate namespace
// never rewrites quiz drafts, legacy study storage or the installed outbox.
(function(root) {
  'use strict';
  const PREFIX='kg-chart-rating-recovery-v1:', ARCHIVE='kg-chart-rating-archive-v1:';
  const copy=x=>JSON.parse(JSON.stringify(x));
  const obj=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
  const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
  const lang=x=>typeof x==='string'&&/^[a-z]{2,3}$/.test(x);
  const ver=x=>Number.isSafeInteger(x)&&x>=0;
  const rev=x=>ver(x)&&x>0;
  const rating=x=>Number.isInteger(x)&&x>=1&&x<=5;
  const timestamp=x=>typeof x==='string'&&Number.isFinite(Date.parse(x));
  const nullableTime=x=>x===null||timestamp(x);
  const err=(message,code,status='pending')=>Object.assign(Error(message),{code,status});
  const invalid=()=>err('Invalid rating recovery data. Nothing was uploaded.','KG_RATING_INVALID','blocked');
  const validTarget=x=>obj(x)&&uuid(x.ownerId)&&lang(x.languageCode)&&uuid(x.vocabularyId)&&rev(x.revision);
  const validState=x=>x===null||(obj(x)&&rating(x.rating)&&nullableTime(x.last_reviewed_at)&&nullableTime(x.updated_at));
  function baseline(data,revision) {
    if(!obj(data)||!ver(data.version)||!validState(data.state)||data.permission_revision!==revision)
      throw err('The server did not confirm the rating baseline.','KG_RATING_BASELINE');
    return copy({version:data.version,state:data.state,permission_revision:data.permission_revision});
  }
  function validate(e) {
    if(!validTarget(e)||e.contract!==1||!uuid(e.eventId)||!ver(e.expectedVersion)||
       e.expectedVersion>=Number.MAX_SAFE_INTEGER||!(e.rating===null||rating(e.rating))||
       !timestamp(e.createdAt)||!validState(e.originalState))throw invalid();
    return e;
  }
  const prefix=(ownerId,languageCode)=>PREFIX+ownerId+':'+languageCode+':';
  const key=e=>prefix(e.ownerId,e.languageCode)+e.eventId;
  const archiveKey=e=>ARCHIVE+e.ownerId+':'+e.languageCode+':'+e.eventId;
  const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  function createStore({storage,makeId=()=>root.crypto.randomUUID(),now=()=>new Date().toISOString()}={}) {
    const target=storage||root.localStorage;
    const load=k=>{
      const raw=target.getItem(k);
      if(raw===null)return null;
      const e=validate(JSON.parse(raw));
      if(key(e)!==k)throw invalid();
      return e;
    };
    const sameStored=e=>{
      validate(e);
      const old=load(key(e));
      if(!old||!equal(old,e))throw err('Original pending rating is missing or changed.','KG_RATING_STORAGE','storage-error');
      return old;
    };
    const list=(ownerId,languageCode)=>{
      if(!uuid(ownerId)||!lang(languageCode))return [];
      const out=[],p=prefix(ownerId,languageCode);
      for(let i=0;i<target.length;i++){
        const k=target.key(i);
        if(typeof k==='string'&&k.startsWith(p)){
          const e=load(k);
          if(!e||e.ownerId!==ownerId||e.languageCode!==languageCode)throw invalid();
          out.push(e);
        }
      }
      return out.sort((a,b)=>a.createdAt.localeCompare(b.createdAt));
    };
    return {
      make(info,before,desired){
        if(!validTarget(info))throw invalid();
        const b=baseline(before,info.revision);
        return validate({contract:1,ownerId:info.ownerId,languageCode:info.languageCode,
          vocabularyId:info.vocabularyId,revision:info.revision,eventId:makeId(),
          expectedVersion:b.version,originalState:b.state,rating:desired,createdAt:now()});
      },
      put(e){
        validate(e);
        const old=load(key(e));
        if(old){if(!equal(old,e))throw invalid();return copy(e);}
        if(target.getItem(archiveKey(e))!==null)throw err('This event is archived.','KG_RATING_ARCHIVED','blocked');
        // Distinct event keys retain concurrent tab attempts rather than
        // overwriting them. Expected versions serialize them at the server.
        if(list(e.ownerId,e.languageCode).some(x=>x.vocabularyId===e.vocabularyId))
          throw err('Resolve the existing pending change for this word first.','KG_RATING_PENDING_KEY','blocked');
        target.setItem(key(e),JSON.stringify(e));sameStored(e);return copy(e);
      },
      list,sameStored,
      remove(e){sameStored(e);target.removeItem(key(e));},
      archive(e,current){
        sameStored(e);
        const b=baseline(current,e.revision);
        // Only a newer confirmed version makes an old request unable to
        // create another mutation. Never abandon an unresolved same-version
        // transport failure merely because its reply was lost.
        if(b.version<=e.expectedVersion)throw err('Retry the original request; its outcome may still be unknown.','KG_RATING_ARCHIVE_UNCERTAIN','blocked');
        const k=archiveKey(e),old=target.getItem(k);
        if(old!==null&&!equal(JSON.parse(old).event,e))throw invalid();
        if(old===null)target.setItem(k,JSON.stringify({event:copy(e),observed:b,archivedAt:now()}));
        sameStored(e);target.removeItem(key(e));
      },
    };
  }
  const inFlight=new Map();
  const rpcError=e=>{
    if(['40001','23505'].includes(e?.code))return err('The original rating or permission version conflicts. The change is retained.',e.code,'conflict');
    if(['42501','PGRST301','PGRST302'].includes(e?.code)||[401,403].includes(e?.status))
      return err('This rating is not currently permitted.','KG_RATING_DENIED','blocked');
    return err('The rating server did not confirm this request. Retry the original change.',e?.code||'KG_RATING_RPC');
  };
  function checkScope(o,t){
    if(!validTarget(t))throw invalid();
    const live=o.getScope?.();
    if(live?.ownerId!==t.ownerId||live?.languageCode!==t.languageCode||
       live?.policy?.state!=='restricted'||live.policy.revision!==t.revision)
      throw err('Account, language or permission revision changed. No new rating was authorized.','KG_RATING_SCOPE','blocked');
    if(o.offlineClient)throw err('Restricted offline rating reconciliation is not yet available.','KG_RATING_OFFLINE','blocked');
  }
  async function owner(o,t){
    checkScope(o,t);
    const result=await o.client.auth.getSession();
    checkScope(o,t);
    if(result?.error)throw rpcError(result.error);
    if(result?.data?.session?.user?.id!==t.ownerId)
      throw err('Signed-in account changed. This rating remains with its original owner.','KG_RATING_OWNER','blocked');
  }
  async function call(o,t,name,args){
    await owner(o,t);
    let result,thrown;
    try{result=await o.client.rpc(name,args);}catch(e){thrown=e;}
    await owner(o,t);
    if(thrown)throw rpcError(thrown);
    if(result?.error)throw rpcError(result.error);
    if(result?.saveDestination==='device')throw err('A local queue is not a restricted server receipt.','KG_RATING_RECEIPT');
    return result?.data;
  }
  async function read(o,t){
    return baseline(await call(o,t,'kg_chart_f2_my_progress_state',{
      p_expected_revision:t.revision,p_kind:'rating',p_language_code:t.languageCode,
      p_vocabulary_id:t.vocabularyId,p_topic_id:null}),t.revision);
  }
  function receipt(data,e){
    if(!obj(data)||data.event_id!==e.eventId||data.event_version!==e.expectedVersion+1||
       !ver(data.current_version)||data.current_version<data.event_version||
       typeof data.replayed!=='boolean'||(!data.replayed&&data.current_version!==data.event_version))
      throw err('The original rating event was not confirmed.','KG_RATING_RECEIPT');
    return data;
  }
  const sameTime=(a,b)=>timestamp(a)&&timestamp(b)&&Date.parse(a)===Date.parse(b);
  async function perform(o,e){
    try{
      validate(e);checkScope(o,e);
      try{o.store.sameStored(e);}catch(_){throw err('Durable original rating event required before sending.','KG_RATING_STORAGE','storage-error');}
      const ack=receipt(await call(o,e,'kg_chart_f2_save_progress',{
        p_expected_revision:e.revision,p_event_id:e.eventId,p_expected_version:e.expectedVersion,
        p_operation:e.rating===null?'rating_delete':'rating_upsert',p_language_code:e.languageCode,
        p_vocabulary_id:e.vocabularyId,p_topic_id:null,p_rating:e.rating,
        p_last_reviewed_at:e.rating===null?null:e.createdAt,p_updated_at:e.rating===null?null:e.createdAt,
        p_completed_at:null}),e);
      // Historical event acknowledgement is NOT the latest rating.
      const current=await read(o,e);
      if(current.version<ack.current_version||(current.version===ack.event_version&&
        (e.rating===null?current.state!==null:current.state?.rating!==e.rating||
        !sameTime(current.state.last_reviewed_at,e.createdAt)||!sameTime(current.state.updated_at,e.createdAt))))
        throw err('Current rating could not be reconciled with the receipt.','KG_RATING_READBACK');
      try{o.store.remove(e);}catch(_){throw err('The event was acknowledged but its local recovery copy could not be cleared. Retry the original event.','KG_RATING_STORAGE','storage-error');}
      return {status:current.version>ack.event_version?'superseded':'saved',event:copy(e),current,receipt:copy(ack)};
    }catch(error){return {status:error?.status||'pending',event:copy(e),
      error:{code:error?.code||'KG_RATING_FAILED',message:error?.message||'Rating confirmation failed.'}};}
  }
  function save(o,e){
    try{validate(e);}catch(error){return Promise.resolve({status:'blocked',error:{code:error.code,message:error.message}});}
    const k=key(e),prior=inFlight.get(k);
    if(prior){
      if(prior.client===o.client&&equal(prior.event,e))return prior.task;
      return Promise.resolve({status:'blocked',error:{code:'KG_RATING_INFLIGHT',message:'A different request is already in flight.'}});
    }
    const original=copy(e);
    const task=perform(o,original).finally(()=>{if(inFlight.get(k)?.task===task)inFlight.delete(k);});
    inFlight.set(k,{event:original,client:o.client,task});return task;
  }
  root.KGRatingSave={createStore,read,save,validate,storagePrefix:PREFIX,archivePrefix:ARCHIVE};
})(typeof window !== 'undefined' ? window : globalThis);


// F2E2b: a completion is a versioned server evidence receipt, not a new
// client timestamp. Keep it separate from quiz/rating drafts and never
// migrate legacy outbox entries into this restricted protocol.
(function(root){
  'use strict';
  const PREFIX='kg-chart-completion-recovery-v1:',ARCHIVE='kg-chart-completion-archive-v1:';
  const cp=x=>JSON.parse(JSON.stringify(x));
  const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
  const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
  const lang=x=>typeof x==='string'&&/^[a-z]{2,3}$/.test(x);
  const topic=x=>typeof x==='string'&&x.length>0&&x.length<=150&&!/[\u0000-\u001f]/.test(x);
  const version=x=>Number.isSafeInteger(x)&&x>=0;
  const time=x=>typeof x==='string'&&Number.isFinite(Date.parse(x));
  const nullableTime=x=>x===null||time(x);
  const TYPES=['native_to_image','image_to_native','devanagari_to_image','english_to_native',
    'listen_to_image','listen_to_native','word_builder','type_word','typing_recall'];
  const err=(message,code,status='pending')=>Object.assign(Error(message),{code,status});
  const invalid=()=>err('Invalid completion recovery data. Nothing was uploaded.','KG_PATH_INVALID','blocked');
  const scope=x=>obj(x)&&uuid(x.ownerId)&&lang(x.languageCode)&&version(x.revision)&&x.revision>0;
  function parseSnapshot(data,t){
    if(!scope(t)||!obj(data)||data.owner_id!==t.ownerId||data.language_code!==t.languageCode||
       data.permission_revision!==t.revision||data.bypass!==false||!nullableTime(data.reset_at)||
       !Array.isArray(data.unlocks)||!data.unlocks.every(topic)||!Array.isArray(data.topics)||
       !Array.isArray(data.counts)||!obj(data.rules)||!Number.isInteger(data.rules.min_attempts)||
       data.rules.min_attempts<1||data.rules.min_attempts>3||!Array.isArray(data.rules.quiz_types)||
       !data.rules.quiz_types.length||!data.rules.quiz_types.every(x=>TYPES.includes(x))||
       new Set(data.rules.quiz_types).size!==data.rules.quiz_types.length)
      throw err('The server did not confirm the learning path.','KG_PATH_SNAPSHOT');
    const ids=new Set(),seen=new Set();
    for(const row of data.topics){
      if(!obj(row)||!topic(row.topic_id)||ids.has(row.topic_id)||!version(row.version)||
         !nullableTime(row.completed_at)||!nullableTime(row.eligible_at)||typeof row.complete!=='boolean'||
         (row.complete&&row.completed_at===null))
        throw err('Invalid completion state from server.','KG_PATH_SNAPSHOT');
      ids.add(row.topic_id);
    }
    if(data.unlocks.some(id=>!ids.has(id)))throw err('Invalid scoped unlock state.','KG_PATH_SNAPSHOT');
    for(const row of data.counts){
      const k=JSON.stringify([row?.vocabulary_id,row?.quiz_type]);
      if(!obj(row)||!uuid(row.vocabulary_id)||!TYPES.includes(row.quiz_type)||!version(row.count)||
         row.count===0||seen.has(k))throw err('Invalid confirmed evidence counts.','KG_PATH_SNAPSHOT');
      seen.add(k);
    }
    return cp(data);
  }
  function validate(e){
    if(!scope(e)||e.contract!==1||!uuid(e.eventId)||!topic(e.topicId)||
       !version(e.expectedVersion)||e.expectedVersion>=Number.MAX_SAFE_INTEGER||
       !nullableTime(e.resetAt)||!time(e.evidenceAt))throw invalid();
    return e;
  }
  const prefix=(ownerId,languageCode)=>PREFIX+ownerId+':'+languageCode+':';
  const key=e=>prefix(e.ownerId,e.languageCode)+e.eventId;
  const archiveKey=e=>ARCHIVE+e.ownerId+':'+e.languageCode+':'+e.eventId;
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  // PostgreSQL timestamps carry microseconds. Keep the whole-second epoch
  // and fractional part separate: Date.parse alone truncates the ordering,
  // while multiplying an epoch by 1000 can exceed safe integer precision.
  // Unknown formats stay recoverable rather than being rounded or guessed.
  function exactTime(value){
    if(typeof value!=='string')return null;
    const m=/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,6}))?(Z|([+-])(\d{2})(?::?(\d{2}))?)$/.exec(value);
    if(!m)return null;
    const [year,month,day,hour,minute,second]=m.slice(1,7).map(Number);
    const zoneHour=Number(m[10]||0),zoneMinute=Number(m[11]||0);
    if(year<1||month<1||month>12||day<1||hour>23||minute>59||second>59||zoneHour>15||zoneMinute>59)return null;
    const date=new Date(0);date.setUTCFullYear(year,month-1,day);date.setUTCHours(hour,minute,second,0);
    if(date.getUTCFullYear()!==year||date.getUTCMonth()!==month-1||date.getUTCDate()!==day)return null;
    const offset=(zoneHour*60+zoneMinute)*(m[9]==='-'?-1:1);
    return {epochMillis:date.getTime()-offset*60000,micros:Number((m[7]||'').padEnd(6,'0'))};
  }
  function compareTime(a,b){
    const left=exactTime(a),right=exactTime(b);
    if(!left||!right)return null;
    return Math.sign(left.epochMillis-right.epochMillis)||Math.sign(left.micros-right.micros);
  }
  function canArchive(e,current){
    try{
      validate(e);
      const snap=parseSnapshot(current,{ownerId:e.ownerId,languageCode:e.languageCode,revision:current?.permission_revision});
      const row=snap.topics.find(x=>x.topic_id===e.topicId);
      if(row&&row.version>e.expectedVersion)return true;
      const boundary=compareTime(snap.reset_at,e.evidenceAt);
      // SQL accepts evidence strictly after reset. Equality is obsolete too,
      // but an unchanged (or unprovable) original cutoff is not new evidence
      // that an uncertain request may be safely archived.
      return boundary!==null&&boundary>=0&&
        (e.resetAt===null||compareTime(snap.reset_at,e.resetAt)===1);
    }catch(_){return false;}
  }
  function createStore({storage,makeId=()=>root.crypto.randomUUID()}={}){
    const target=storage||root.localStorage;
    const load=k=>{
      const raw=target.getItem(k);
      if(raw===null)return null;
      const e=validate(JSON.parse(raw));if(key(e)!==k)throw invalid();return e;
    };
    const list=(ownerId,languageCode)=>{
      if(!uuid(ownerId)||!lang(languageCode))return [];
      const p=prefix(ownerId,languageCode),out=[];
      for(let i=0;i<target.length;i++){const k=target.key(i);
        if(typeof k==='string'&&k.startsWith(p)){const e=load(k);if(!e)throw invalid();out.push(e);}}
      return out;
    };
    const sameStored=e=>{
      validate(e);const old=load(key(e));
      if(!old||!same(old,e))throw err('Original completion event is missing or changed.','KG_PATH_STORAGE','storage-error');
    };
    return {
      make(t,snapshot,id){
        const snap=parseSnapshot(snapshot,t),row=snap.topics.find(x=>x.topic_id===id);
        if(!row||row.complete||row.eligible_at===null)throw err('No matching confirmed eligibility.','KG_PATH_INELIGIBLE','blocked');
        return validate({contract:1,ownerId:t.ownerId,languageCode:t.languageCode,revision:t.revision,
          eventId:makeId(),topicId:id,expectedVersion:row.version,resetAt:snap.reset_at,evidenceAt:row.eligible_at});
      },
      put(e){
        validate(e);const old=load(key(e));
        if(old){if(!same(old,e))throw invalid();return cp(e);}
        if(target.getItem(archiveKey(e))!==null||list(e.ownerId,e.languageCode).some(x=>x.topicId===e.topicId))
          throw err('Resolve the original pending completion first.','KG_PATH_PENDING_KEY','blocked');
        target.setItem(key(e),JSON.stringify(e));sameStored(e);return cp(e);
      },
      list,sameStored,remove(e){sameStored(e);target.removeItem(key(e));},
      archive(e,current,t){
        sameStored(e);const snap=parseSnapshot(current,t),row=snap.topics.find(x=>x.topic_id===e.topicId);
        if(t.ownerId!==e.ownerId||t.languageCode!==e.languageCode||
           !canArchive(e,snap))
          throw err('The old request may still be awaiting acknowledgement. Retry or retain it.','KG_PATH_ARCHIVE_UNCERTAIN','blocked');
        const k=archiveKey(e),old=target.getItem(k);
        if(old!==null&&!same(JSON.parse(old).event,e))throw invalid();
        if(old===null)target.setItem(k,JSON.stringify({event:cp(e),observed:{reset_at:snap.reset_at,topic:row||null,
          permission_revision:snap.permission_revision}}));
        sameStored(e);target.removeItem(key(e));
      }
    };
  }
  function check(o,t){
    const s=o.getScope?.();
    if(!scope(t)||s?.ownerId!==t.ownerId||s?.languageCode!==t.languageCode||
       s?.policy?.state!=='restricted'||s.policy.revision!==t.revision)
      throw err('Account, language or permission revision changed. Original completion retained.','KG_PATH_SCOPE','blocked');
    if(o.offlineClient)throw err('Restricted offline completion reconciliation is not available yet.','KG_PATH_OFFLINE','blocked');
  }
  const rpcError=e=>{
    if(['40001','23505'].includes(e?.code))return err('Original completion conflicts with the current version or reset. It is retained.',e.code,'conflict');
    if(['42501','PGRST301','PGRST302'].includes(e?.code)||[401,403].includes(e?.status))
      return err('Completion is not currently permitted. Original request retained.','KG_PATH_DENIED','blocked');
    return err('The server did not confirm completion. Retry the original request.',e?.code||'KG_PATH_RPC');
  };
  async function owner(o,t){
    check(o,t);const result=await o.client.auth.getSession();check(o,t);
    if(result?.error)throw rpcError(result.error);
    if(result?.data?.session?.user?.id!==t.ownerId)throw err('Signed-in account changed.','KG_PATH_OWNER','blocked');
  }
  async function call(o,t,name,args){
    await owner(o,t);let result,thrown;
    try{result=await o.client.rpc(name,args);}catch(e){thrown=e;}
    await owner(o,t);
    if(thrown)throw rpcError(thrown);
    if(result?.error)throw rpcError(result.error);
    if(result?.saveDestination==='device')throw err('A local queue is not a restricted server receipt.','KG_PATH_RECEIPT');
    return result?.data;
  }
  async function read(o,t){
    return parseSnapshot(await call(o,t,'kg_chart_f2_my_completion_path',{
      p_expected_revision:t.revision,p_lang:t.languageCode}),t);
  }
  const flights=new Map();
  async function perform(o,e){
    try{
      validate(e);check(o,e);
      try{o.store.sameStored(e);}catch(_){throw err('A durable original completion event is required.','KG_PATH_STORAGE','storage-error');}
      const a=await call(o,e,'kg_chart_f2_complete_topic',{
        p_expected_revision:e.revision,p_event_id:e.eventId,p_expected_version:e.expectedVersion,
        p_language_code:e.languageCode,p_topic_id:e.topicId,p_reset_at:e.resetAt,p_evidence_at:e.evidenceAt});
      if(!obj(a)||a.event_id!==e.eventId||a.owner_id!==e.ownerId||a.language_code!==e.languageCode||
         a.topic_id!==e.topicId||a.permission_revision!==e.revision||a.reset_at!==e.resetAt||
         a.completed_at!==e.evidenceAt||a.event_version!==e.expectedVersion+1||
         !version(a.current_version)||a.current_version<a.event_version||typeof a.replayed!=='boolean'||
         (!a.replayed&&a.current_version!==a.event_version))
        throw err('The original completion receipt could not be verified.','KG_PATH_RECEIPT');
      const current=await read(o,e),row=current.topics.find(x=>x.topic_id===e.topicId);
      if(current.reset_at!==e.resetAt||!row||!row.complete||row.version<a.current_version||
         (row.version===a.event_version&&row.completed_at!==e.evidenceAt))
        throw err('Current completion does not match the original receipt.','KG_PATH_READBACK','conflict');
      try{o.store.remove(e);}catch(_){throw err('Completion was acknowledged but recovery could not be cleared. Retry the original event.','KG_PATH_STORAGE','storage-error');}
      return {status:row.version>a.event_version?'superseded':'saved',event:cp(e),current,receipt:cp(a)};
    }catch(error){return {status:error?.status||'pending',event:cp(e),error:{
      code:error?.code||'KG_PATH_FAILED',message:error?.message||'Completion not confirmed.'}};}
  }
  function save(o,e){
    try{validate(e);}catch(error){return Promise.resolve({status:'blocked',error:{message:error.message,code:error.code}});}
    const k=key(e),prior=flights.get(k);
    if(prior)return prior.client===o.client&&same(prior.event,e)?prior.task:
      Promise.resolve({status:'blocked',error:{message:'A different completion is already in flight.',code:'KG_PATH_INFLIGHT'}});
    const original=cp(e),task=perform(o,original).finally(()=>{if(flights.get(k)?.task===task)flights.delete(k);});
    flights.set(k,{client:o.client,event:original,task});return task;
  }
  root.KGCompletionSave={createStore,parseSnapshot,canArchive,read,save,validate,storagePrefix:PREFIX,archivePrefix:ARCHIVE};
})(typeof window!=='undefined'?window:globalThis);


// F2E2c: restricted difficulty state is server-owned. These RPCs have an
// expected version but no replay receipt: never repeat an uncertain mutation.
// Reopening reads current state; no level mirror, recovery queue or history
// is written here. Quiz/rating/completion recovery remains independent.
(function(root){
  'use strict';
  const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
  const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
  const lang=x=>typeof x==='string'&&/^[a-z]{2,3}$/.test(x);
  const integer=x=>Number.isSafeInteger(x)&&x>=0;
  const level=x=>Number.isInteger(x)&&x>=1&&x<=4;
  const cp=x=>JSON.parse(JSON.stringify(x));
  const err=(message,code,status='unavailable')=>Object.assign(Error(message),{code,status});
  const detail=e=>({code:e?.code||'KG_LEVEL_FAILED',message:e?.message||'Difficulty could not be verified.'});
  const target=t=>obj(t)&&uuid(t.ownerId)&&lang(t.languageCode)&&integer(t.revision)&&t.revision>0;
  const inFlight=new Map();
  function parseState(data){
    if(!obj(data)||!level(data.level)||!level(data.unlocked)||data.level>data.unlocked||!integer(data.version))
      throw err('The server did not return a valid difficulty state.','KG_LEVEL_STATE');
    return {level:data.level,unlocked:data.unlocked,version:data.version};
  }
  function scope(o,t){
    if(!target(t))throw err('Difficulty requires a verified learner and language.','KG_LEVEL_TARGET','blocked');
    const live=o.getScope?.();
    if(live?.ownerId!==t.ownerId||live?.languageCode!==t.languageCode||
       live?.policy?.state!=='restricted'||live.policy.revision!==t.revision)
      throw err('Account, language or permission revision changed. Refresh difficulty in the current scope.','KG_LEVEL_SCOPE','blocked');
    if(o.offlineClient)throw err('Restricted difficulty needs an online server connection.','KG_LEVEL_OFFLINE','blocked');
  }
  const rpcError=e=>['42501','PGRST301','PGRST302'].includes(e?.code)||[401,403].includes(e?.status)
    ?err('This difficulty request is not currently permitted.','KG_LEVEL_DENIED','blocked')
    :e?.code==='40001'?err('Difficulty or access changed on the server. Review current state before making a new change.','KG_LEVEL_CONFLICT')
    :err('The difficulty request was not confirmed. Review current state before making a new change.',e?.code||'KG_LEVEL_RPC');
  async function owner(o,t){
    scope(o,t);
    let identity;
    try{identity=await o.client.auth.getSession();}catch(_){throw err('Sign-in could not be verified.','KG_LEVEL_AUTH','blocked');}
    scope(o,t);
    if(identity?.error)throw rpcError(identity.error);
    if(identity?.data?.session?.user?.id!==t.ownerId)
      throw err('The signed-in account changed. Refresh difficulty for the current learner.','KG_LEVEL_OWNER','blocked');
  }
  async function call(o,t,name,args){
    await owner(o,t);
    let result,failure;
    try{result=await o.client.rpc(name,args);}catch(error){failure=error;}
    await owner(o,t);
    if(failure)throw rpcError(failure);
    if(result?.error)throw rpcError(result.error);
    if(result?.saveDestination==='device')throw err('A device queue cannot confirm restricted difficulty.','KG_LEVEL_DEVICE');
    return result?.data;
  }
  async function read(o,t){
    scope(o,t);
    const original=cp(t);
    return parseState(await call(o,original,'kg_chart_f2_level_state',{
      p_expected_revision:original.revision,p_lang:original.languageCode}));
  }
  function acknowledgement(data,before,operation,desired){
    const state=parseState(data);
    if(operation==='select'){
      if(state.level!==desired||state.unlocked!==before.unlocked||
         state.version!==before.version+(desired===before.level?0:1))
        throw err('The server did not confirm the requested difficulty selection.','KG_LEVEL_ACK');
      return {state,advanced:null,evaluation:null};
    }
    const delta=state.unlocked-before.unlocked;
    if(state.level!==before.level||![0,1].includes(delta)||state.version!==before.version+delta||
       !integer(data.evaluated_total)||!integer(data.evaluated_correct)||data.evaluated_correct>data.evaluated_total||
       !Number.isInteger(data.required_answers)||data.required_answers<10||data.required_answers>200||
       !Number.isInteger(data.required_pct)||data.required_pct<50||data.required_pct>100)
      throw err('The server did not confirm the advancement evaluation.','KG_LEVEL_ACK');
    // Whole sessions can exceed the answer target; their complete score is
    // used. The bounded protocol accepts at most 500 answers per session.
    if(data.evaluated_total>data.required_answers+499||
       (before.unlocked===4&&(data.evaluated_total!==0||data.evaluated_correct!==0)))
      throw err('The server returned inconsistent advancement evidence.','KG_LEVEL_ACK');
    const qualifies=before.unlocked<4&&data.evaluated_total>=data.required_answers&&
      data.evaluated_correct*100>=data.required_pct*data.evaluated_total;
    if((delta===1)!==qualifies)
      throw err('The server returned an inconsistent difficulty transition.','KG_LEVEL_ACK');
    // After advancement the counts describe the OLD ceiling, not progress
    // toward yet another level. Do not recycle them for the new ceiling.
    return {state,advanced:delta?state.unlocked:null,evaluation:delta||state.unlocked===4?null:{
      level:before.unlocked,total:data.evaluated_total,correct:data.evaluated_correct,
      requiredAnswers:data.required_answers,requiredPct:data.required_pct,
      pct:data.evaluated_total?Math.floor(data.evaluated_correct*100/data.evaluated_total):0}};
  }
  const sameState=(a,b)=>a.level===b.level&&a.unlocked===b.unlocked&&a.version===b.version;
  async function perform(o,t,before,operation,desired){
    let ack,failure;
    try{
      const data=await call(o,t,operation==='select'?'kg_chart_f2_select_difficulty':'kg_chart_f2_check_level_up',{
        p_expected_revision:t.revision,p_lang:t.languageCode,p_expected_version:before.version,
        ...(operation==='select'?{p_level:desired}:{})});
      ack=acknowledgement(data,before,operation,desired);
    }catch(error){failure=error;}
    // Always reconcile by state only. Even retrying the same check version
    // could evaluate evidence that arrived after the original no-op.
    let current;
    try{current=await read(o,t);}catch(error){return {status:error?.status||'unavailable',error:detail(error)};}
    if(current.version<before.version||(current.version===before.version&&!sameState(current,before)))
      return {status:'unavailable',error:detail(err('Current difficulty is inconsistent with its verified baseline. Refresh difficulty before continuing.','KG_LEVEL_READBACK'))};
    if(failure)return {status:'reconciled',current,advanced:null,evaluation:null,error:detail(failure)};
    if(current.version<ack.state.version||(current.version===ack.state.version&&!sameState(current,ack.state)))
      return {status:'unavailable',error:detail(err('Current difficulty did not match the acknowledgement. Refresh difficulty before continuing.','KG_LEVEL_READBACK'))};
    if(current.version>ack.state.version)return {status:'superseded',current,advanced:null,evaluation:null,
      error:detail(err('A newer server difficulty is shown. This request does not confirm the current selection or an unlock.','KG_LEVEL_SUPERSEDED'))};
    return {status:'confirmed',current,advanced:ack.advanced,evaluation:ack.evaluation};
  }
  function mutate(o,t,before,operation,desired){
    let original,baseline;
    try{
      scope(o,t);original=cp(t);baseline=parseState(before);
      if(baseline.version>=Number.MAX_SAFE_INTEGER||!['select','check'].includes(operation)||
         (operation==='select'&&(!level(desired)||desired>baseline.unlocked)))
        throw err('Choose a currently unlocked difficulty from a verified state.','KG_LEVEL_REQUEST','blocked');
    }catch(error){return Promise.resolve({status:error?.status||'blocked',error:detail(error)});}
    const key=original.ownerId+':'+original.languageCode;
    const request=JSON.stringify({target:original,before:baseline,operation,desired});
    const prior=inFlight.get(key);
    if(prior){
      if(prior.client===o.client&&prior.request===request)return prior.task;
      return Promise.resolve({status:'busy',error:detail(err('Finish the difficulty request already in progress.','KG_LEVEL_BUSY'))});
    }
    const task=perform(o,original,baseline,operation,desired)
      .finally(()=>{if(inFlight.get(key)?.task===task)inFlight.delete(key);});
    inFlight.set(key,{client:o.client,request,task});
    return task;
  }
  root.KGLevelState={read,parseState,
    select:(o,t,before,desired)=>mutate(o,t,before,'select',desired),
    check:(o,t,before)=>mutate(o,t,before,'check')};
})(typeof window !== 'undefined' ? window : globalThis);

// F2E2d: account-wide, versioned preference events. Only newly authored
// field patches enter this namespace; historical device mirrors and the
// installed outbox are never read, relabelled or converted here.
(function(root) {
  'use strict';
  const PREFIX='kg-chart-preference-recovery-v1:',ARCHIVE='kg-chart-preference-archive-v1:';
  const cp=x=>JSON.parse(JSON.stringify(x));
  const obj=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
  const own=(x,k)=>Object.prototype.hasOwnProperty.call(x,k);
  const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(x);
  const version=x=>Number.isSafeInteger(x)&&x>=0;
  const target=x=>obj(x)&&uuid(x.ownerId)&&version(x.revision)&&x.revision>0;
  const exact=(x,keys)=>obj(x)&&Object.keys(x).length===keys.length&&keys.every(k=>own(x,k));
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const err=(message,code,status='pending')=>Object.assign(Error(message),{code,status});
  const invalid=()=>err('Invalid preference recovery data. The original data is retained.','KG_PREF_INVALID','blocked');
  const detail=e=>({code:e?.code||'KG_PREF_FAILED',message:e?.message||'Preferences were not confirmed.'});
  function bytes(s){let n=0;for(const c of s){const p=c.codePointAt(0);n+=p<=127?1:p<=2047?2:p<=65535?3:4;}return n;}
  // PostgreSQL compares timestamptz instants at microsecond precision. Date
  // alone would collapse distinct last-run timestamps into a false tie.
  function instant(value){
    if(typeof value!=='string')throw invalid();
    const m=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,6}))?(Z|([+-])(\d{2}):(\d{2}))$/.exec(value);
    if(!m)throw invalid();
    const [y,mo,d,h,mi,s]=m.slice(1,7).map(Number),oh=Number(m[10]||0),om=Number(m[11]||0);
    if(y<1||mo<1||mo>12||d<1||d>31||h>23||mi>59||s>59||oh>15||om>59)throw invalid();
    const dt=new Date(0);dt.setUTCFullYear(y,mo-1,d);dt.setUTCHours(h,mi,s,0);
    if(dt.getUTCFullYear()!==y||dt.getUTCMonth()!==mo-1||dt.getUTCDate()!==d)throw invalid();
    const offset=(oh*60+om)*60000*(m[9]==='-'?-1:1);
    return BigInt(dt.getTime()-offset)*1000n+BigInt((m[7]||'').padEnd(6,'0'));
  }
  function typingKey(k){
    if(typeof k!=='string'||bytes(k)>512||/[\u0000-\u001f\u007f]/.test(k))return false;
    const p=k.split('|');
    return (p.length===3||p.length===4)&&/^[a-z]{2,3}$/.test(p[0])&&
      ['copy','recall'].includes(p[1])&&p[2]==='words'&&
      (p.length===3||(p[3]!==''&&p[3]===p[3].trim()&&p[3]!=='all'&&[...p[3]].length<=200));
  }
  function validBest(v,checkFuture=true){
    if(!exact(v,['cpm','last','at'])||!Number.isInteger(v.cpm)||v.cpm<0||v.cpm>100000||
      !Number.isInteger(v.last)||v.last<0||v.last>v.cpm)return false;
    try{const at=instant(v.at);return !checkFuture||at<=BigInt(Date.now()+300000)*1000n;}catch(_){return false;}
  }
  const validMap=(m,checkFuture=true)=>obj(m)&&Object.entries(m).every(([k,v])=>typingKey(k)&&validBest(v,checkFuture));
  // Match JSONB's separator overhead as well as UTF-8 bytes at this boundary.
  const wireJson=x=>obj(x)?'{'+Object.entries(x).map(([k,v])=>JSON.stringify(k)+': '+wireJson(v)).join(', ')+'}':JSON.stringify(x);
  function patchValid(p,checkFuture=true){
    return obj(p)&&Object.keys(p).length>0&&Object.keys(p).every(k=>['audio_voice','audio_muted','typing_best'].includes(k))&&
      (!own(p,'audio_voice')||['m','f'].includes(p.audio_voice))&&
      (!own(p,'audio_muted')||typeof p.audio_muted==='boolean')&&
      (!own(p,'typing_best')||(validMap(p.typing_best,checkFuture)&&Object.keys(p.typing_best).length>=1&&Object.keys(p.typing_best).length<=50))&&
      bytes(wireJson(p))<=65536;
  }
  function parseState(data,t,checkFuture=true){
    if(!target(t)||!obj(data)||data.owner_id!==t.ownerId||data.permission_revision!==t.revision||
      !version(data.version)||!['m','f'].includes(data.audio_voice)||typeof data.audio_muted!=='boolean'||!validMap(data.typing_best,checkFuture))
      throw err('The server did not return verified account preferences.','KG_PREF_STATE');
    return cp({owner_id:data.owner_id,permission_revision:data.permission_revision,version:data.version,
      audio_voice:data.audio_voice,audio_muted:data.audio_muted,typing_best:data.typing_best});
  }
  function validate(e){
    if(!exact(e,['contract','ownerId','revision','eventId','expectedVersion','patch','originalState','createdAt'])||
      !target(e)||e.contract!==1||!uuid(e.eventId)||!version(e.expectedVersion)||e.expectedVersion>=Number.MAX_SAFE_INTEGER||
      !patchValid(e.patch,false)||!exact(e.originalState,['audio_voice','audio_muted','typing_best'])||
      !['m','f'].includes(e.originalState.audio_voice)||typeof e.originalState.audio_muted!=='boolean'||
      !obj(e.originalState.typing_best))throw invalid();
    instant(e.createdAt);
    const keys=Object.keys(e.patch.typing_best||{}),before=e.originalState.typing_best;
    // A clock correction must not make a previously authored event unreadable.
    // Initial authoring/read use the future bound; the server rechecks retries.
    if(Object.keys(before).length!==keys.length||keys.some(k=>!own(before,k)||(before[k]!==null&&!validBest(before[k],false))))throw invalid();
    return e;
  }
  const key=e=>PREFIX+e.ownerId+':'+e.eventId;
  const archiveKey=e=>ARCHIVE+e.ownerId+':'+e.eventId;
  const COMPLETE='kg-chart-preference-archive-complete-v1:';
  const completionKey=e=>COMPLETE+e.ownerId+':'+e.eventId;
  function createStore({storage,makeId=()=>root.crypto.randomUUID(),now=()=>new Date().toISOString()}={}){
    const storageTarget=storage||root.localStorage;
    // Inventory need not reopen archive-only history already proved terminal
    // in this view. Replay guards still revalidate durable proof every time.
    const completedArchives=new Set();
    const load=k=>{
      const raw=storageTarget.getItem(k);if(raw===null)return null;
      const e=validate(JSON.parse(raw));if(key(e)!==k)throw invalid();return e;
    };
    const sameStored=e=>{
      validate(e);const old=load(key(e));
      if(!old||!same(old,e))throw err('The durable original preference event is missing or changed.','KG_PREF_STORAGE','storage-error');
      return old;
    };
    const archiveEvidence=(e,raw)=>{
      validate(e);if(raw===null)return null;
      const saved=JSON.parse(raw);
      if(!exact(saved,['event','observed','archivedAt'])||!same(saved.event,e))
        throw err('The original event could not be archived.','KG_PREF_STORAGE','storage-error');
      instant(saved.archivedAt);
      if(parseState(saved.observed,e,false).version<=e.expectedVersion)
        throw err('The archive does not preserve a newer verified preference version.','KG_PREF_STORAGE','storage-error');
      return raw;
    };
    const readArchive=e=>archiveEvidence(e,storageTarget.getItem(archiveKey(e)));
    const complete=(e,raw)=>{
      // Keep the existing archive bytes as the proof. A separate immutable
      // receipt records that pending cleanup was observed to have completed;
      // a stale put cannot turn that fact back into failed cleanup.
      if(raw===null||readArchive(e)!==raw)throw invalid();
      const k=completionKey(e),old=storageTarget.getItem(k);
      if(old!==null&&old!==raw)throw invalid();
      if(old===null)storageTarget.setItem(k,raw);
      if(storageTarget.getItem(k)!==raw)
        throw err('Archive completion could not be verified. Finish archiving the original change.','KG_PREF_STORAGE','storage-error');
    };
    const archiveStatus=e=>{
      validate(e);
      let raw=readArchive(e),done=storageTarget.getItem(completionKey(e));
      if(raw===null&&done===null)return 'none';
      const pending=load(key(e));
      if(pending&&!same(pending,e))throw invalid();
      if(done===null)done=storageTarget.getItem(completionKey(e));
      if(done!==null){
        // The first archive read may precede another view's completed
        // archive. Revalidate its exact bytes before trusting the receipt.
        if(raw!==done)raw=readArchive(e);
        if(raw===null||raw!==done)throw invalid();
        completedArchives.add(archiveKey(e));
        return 'archived';
      }
      if(pending)return 'incomplete';
      // Older completed archives have no receipt. A validated archive plus
      // observed pending absence permits recording completion without
      // changing either original format. A write failure stays recoverable.
      complete(e,raw);
      completedArchives.add(archiveKey(e));
      return 'archived';
    };
    const requireUnarchived=e=>{
      const status=archiveStatus(e);
      if(status==='archived')throw err('This preference event is archived.','KG_PREF_ARCHIVED','archived');
      if(status==='incomplete')throw err('The archive is retained, but its pending record could not be cleared. Finish archiving the original change.','KG_PREF_ARCHIVE_INCOMPLETE','blocked');
    };
    const list=ownerId=>{
      if(!uuid(ownerId))return [];
      const out=[],p=PREFIX+ownerId+':',a=ARCHIVE+ownerId+':',seen=new Set(),keys=[];
      for(let i=0;i<storageTarget.length;i++){
        const k=storageTarget.key(i);if(typeof k==='string')keys.push(k);
      }
      for(const k of keys){
        if(k.startsWith(p)){const e=load(k);if(!e||e.ownerId!==ownerId)throw invalid();out.push(e);seen.add(e.eventId);}
      }
      for(const k of keys){
        if(!k.startsWith(a)||seen.has(k.slice(a.length))||completedArchives.has(k))continue;
        const raw=storageTarget.getItem(k);if(raw===null)continue;
        const e=validate(JSON.parse(raw)?.event);
        if(archiveKey(e)!==k||e.ownerId!==ownerId)throw invalid();
        archiveEvidence(e,raw);
        // If receipt persistence failed after removal, recover the exact
        // event from its validated archive, including after a page reload.
        // Keep raw pending inventory unchanged; callers classify terminal
        // duplicates with archiveStatus instead of deleting during a read.
        let done;try{done=storageTarget.getItem(completionKey(e));}catch(_){done=null;}
        if(done!==raw)out.push(e);else completedArchives.add(k);
      }
      return out.sort((a,b)=>a.createdAt.localeCompare(b.createdAt)||a.eventId.localeCompare(b.eventId));
    };
    return {
      make(t,before,patch){
        const b=parseState(before,t);if(!patchValid(patch))throw invalid();
        const originalState={audio_voice:b.audio_voice,audio_muted:b.audio_muted,
          typing_best:Object.fromEntries(Object.keys(patch.typing_best||{}).map(k=>[k,b.typing_best[k]??null]))};
        return cp(validate({contract:1,ownerId:t.ownerId,revision:t.revision,eventId:makeId(),
          expectedVersion:b.version,patch:cp(patch),originalState,createdAt:now()}));
      },
      put(e){
        validate(e);requireUnarchived(e);const old=load(key(e));
        if(old){if(!same(old,e))throw invalid();requireUnarchived(e);return cp(e);}
        // Separate event keys preserve a run that finishes while an audio
        // request is uncertain. The server baseline serializes competing
        // events; none is silently rebased or overwritten locally.
        storageTarget.setItem(key(e),JSON.stringify(e));
        try{sameStored(e);}catch(error){requireUnarchived(e);throw error;}
        // No pending write may follow this check. A completed receipt wins
        // even if this exact stale write raced the other view's cleanup.
        // Leave redundant original bytes intact; never delete on inference.
        requireUnarchived(e);return cp(e);
      },
      list,sameStored,archiveStatus,requireUnarchived,
      remove(e){requireUnarchived(e);sameStored(e);storageTarget.removeItem(key(e));if(storageTarget.getItem(key(e))!==null)throw err('Preference recovery could not be cleared.','KG_PREF_STORAGE','storage-error');},
      archive(e,current){
        validate(e);const b=parseState(current,e);
        if(b.version<=e.expectedVersion)throw err('The original request may still complete. Retain it or retry it exactly.','KG_PREF_ARCHIVE_UNCERTAIN','blocked');
        const k=archiveKey(e),old=readArchive(e);
        if(old===null){
          sameStored(e);
          storageTarget.setItem(k,JSON.stringify({event:cp(e),observed:b,archivedAt:now()}));
        }
        const raw=readArchive(e),done=storageTarget.getItem(completionKey(e));
        if(raw===null||(done!==null&&done!==raw))throw invalid();
        const pending=load(key(e));
        if(pending){
          if(!same(pending,e))throw invalid();
          storageTarget.removeItem(key(e));
          if(storageTarget.getItem(key(e))!==null)
            throw err('The archived preference event is still pending on this device.','KG_PREF_STORAGE','storage-error');
        }
        complete(e,raw);
        if(archiveStatus(e)!=='archived')throw err('The archived preference event is still pending on this device.','KG_PREF_STORAGE','storage-error');
      },
    };
  }
  const rpcError=e=>['40001','23505'].includes(e?.code)
    ?err('The original preference version or event conflicts. The change is retained.',e.code,'conflict')
    :['42501','PGRST301','PGRST302'].includes(e?.code)||[401,403].includes(e?.status)
      ?err('This preference change is not currently permitted. Its original owner and revision are retained.','KG_PREF_DENIED','blocked')
      :err('The server did not confirm this preference change. Retry the original event.',e?.code||'KG_PREF_RPC');
  function checkScope(o,t){
    if(!target(t))throw invalid();
    const live=o.getScope?.();
    if(live?.ownerId!==t.ownerId||live?.policy?.state!=='restricted'||live.policy.revision!==t.revision)
      throw err('Account or permission revision changed. Original preferences are retained.','KG_PREF_SCOPE','blocked');
    if(o.offlineClient)throw err('Restricted preferences require the online server.','KG_PREF_OFFLINE','blocked');
  }
  async function owner(o,t){
    checkScope(o,t);let auth;
    try{auth=await o.client.auth.getSession();}catch(_){throw err('The preference owner could not be verified.','KG_PREF_AUTH','blocked');}
    checkScope(o,t);
    if(auth?.error||auth?.data?.session?.user?.id!==t.ownerId)
      throw err('The signed-in account no longer matches the preference owner.','KG_PREF_OWNER','blocked');
  }
  async function call(o,t,name,args,guard=()=>{}){
    await owner(o,t);guard();let result,thrown;
    try{result=await o.client.rpc(name,args);}catch(e){thrown=e;}
    await owner(o,t);guard();
    if(thrown)throw rpcError(thrown);if(result?.error)throw rpcError(result.error);
    if(result?.saveDestination==='device')throw err('A device queue cannot confirm account preferences.','KG_PREF_DEVICE');
    return result?.data;
  }
  async function read(o,t,guard){
    const original=cp(t);
    return parseState(await call(o,original,'kg_chart_f2_my_preferences',{
      p_expected_revision:original.revision,p_owner_id:original.ownerId},guard),original);
  }
  function receipt(data,e){
    if(!obj(data)||data.owner_id!==e.ownerId||data.permission_revision!==e.revision||data.event_id!==e.eventId||
      data.event_version!==e.expectedVersion+1||!version(data.current_version)||data.current_version<data.event_version||
      typeof data.replayed!=='boolean'||(!data.replayed&&data.current_version!==data.event_version))
      throw err('The server did not confirm the original preference event.','KG_PREF_RECEIPT');
    return cp(data);
  }
  function mergedBest(before,next){
    if(before===null)return next;
    const a=instant(before.at),b=instant(next.at);
    if(a===b&&before.last!==next.last)throw err('Equal-time typing results need reconciliation.','KG_PREF_TIME_CONFLICT','conflict');
    const latest=b>a?next:before;
    return {cpm:Math.max(before.cpm,next.cpm),last:latest.last,at:latest.at};
  }
  function matchesEvent(current,e){
    const before=e.originalState,p=e.patch;
    if(current.audio_voice!==(own(p,'audio_voice')?p.audio_voice:before.audio_voice)||
      current.audio_muted!==(own(p,'audio_muted')?p.audio_muted:before.audio_muted))return false;
    return Object.entries(p.typing_best||{}).every(([k,v])=>{
      const expected=mergedBest(before.typing_best[k],v),actual=current.typing_best[k];
      return actual&&actual.cpm===expected.cpm&&actual.last===expected.last&&instant(actual.at)===instant(expected.at);
    });
  }
  async function perform(o,e){
    try{
      validate(e);checkScope(o,e);
      const guard=()=>{
        try{o.store.requireUnarchived(e);o.store.sameStored(e);}
        catch(error){
          if(error?.code==='KG_PREF_ARCHIVED'||error?.code==='KG_PREF_ARCHIVE_INCOMPLETE')throw error;
          throw err('A durable original preference event is required before sending.','KG_PREF_STORAGE','storage-error');
        }
      };
      guard();
      const ack=receipt(await call(o,e,'kg_chart_f2_patch_preferences',{
        p_expected_revision:e.revision,p_owner_id:e.ownerId,p_event_id:e.eventId,
        p_expected_version:e.expectedVersion,p_patch:cp(e.patch)},guard),e);
      const current=await read(o,e,guard);
      guard();
      if(current.version<ack.current_version||(current.version===ack.event_version&&!matchesEvent(current,e)))
        throw err('Current preferences do not match the verified event receipt.','KG_PREF_READBACK');
      try{o.store.remove(e);}catch(error){
        if(error?.code==='KG_PREF_ARCHIVED'||error?.code==='KG_PREF_ARCHIVE_INCOMPLETE')throw error;
        throw err('Preferences were acknowledged but recovery could not be cleared. Retry the original event.','KG_PREF_STORAGE','storage-error');
      }
      return {status:current.version>ack.event_version?'superseded':'saved',event:cp(e),current,receipt:ack};
    }catch(error){return {status:error?.status||'pending',event:cp(e),error:detail(error)};}
  }
  const inFlight=new Map();
  function save(o,e){
    try{validate(e);}catch(error){return Promise.resolve({status:'blocked',error:detail(error)});}
    const previous=inFlight.get(e.ownerId);
    if(previous){
      if(previous.client===o.client&&same(previous.event,e))return previous.task;
      return Promise.resolve({status:'blocked',event:cp(e),error:detail(err('Another account preference change is still in progress. The original change is retained.','KG_PREF_BUSY'))});
    }
    const original=cp(e),task=perform(o,original).finally(()=>{if(inFlight.get(original.ownerId)?.task===task)inFlight.delete(original.ownerId);});
    inFlight.set(original.ownerId,{event:original,client:o.client,task});return task;
  }
  root.KGPreferenceSave={createStore,parseState,read,save,validate,typingKey,instant,
    storagePrefix:PREFIX,archivePrefix:ARCHIVE,completionPrefix:COMPLETE};
})(typeof window !== 'undefined' ? window : globalThis);

// F2E2e: immutable authored flag selections and separate batch receipts.
// These records never adopt legacy queued flags, invent replacement IDs or
// imply that an accepted report still has a particular moderation status.
(function(root){
  'use strict';
  const PREFIX='kg-chart-flag-recovery-v1:',ACK='kg-chart-flag-receipt-v1:',DONE='kg-chart-flag-complete-v1:';
  const BATCH_LIMIT=10,BYTE_LIMIT=262144;
  const cp=x=>JSON.parse(JSON.stringify(x));
  const obj=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
  const own=(x,k)=>Object.prototype.hasOwnProperty.call(x,k);
  const exact=(x,keys)=>obj(x)&&Object.keys(x).length===keys.length&&keys.every(k=>own(x,k));
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(x);
  const lang=x=>typeof x==='string'&&/^[a-z]{2,3}$/.test(x);
  const target=x=>obj(x)&&uuid(x.ownerId)&&lang(x.languageCode)&&
    Number.isSafeInteger(x.revision)&&x.revision>0;
  const err=(message,code,status='pending')=>Object.assign(Error(message),{code,status});
  const invalid=()=>err('Invalid flag recovery data. The original data is retained.','KG_FLAG_INVALID','blocked');
  const storageError=()=>err('The original flag selection or its confirmation could not be stored. Keep it and retry exactly.','KG_FLAG_STORAGE','storage-error');
  const detail=e=>({code:e?.code||'KG_FLAG_FAILED',message:e?.message||'The reports were not fully confirmed.'});
  function bytes(s){let n=0;for(const c of s){const p=c.codePointAt(0);n+=p<=127?1:p<=2047?2:p<=65535?3:4;}return n;}
  // JSONB emits a space after each comma and colon. Include that overhead,
  // string escaping and UTF-8 bytes when fixing the original partitions.
  const wireJson=x=>Array.isArray(x)?'['+x.map(wireJson).join(', ')+']':obj(x)
    ?'{'+Object.entries(x).map(([k,v])=>JSON.stringify(k)+': '+wireJson(v)).join(', ')+'}':JSON.stringify(x);
  const textValid=(s,max)=>s===null||(typeof s==='string'&&bytes(s)<=max&&
    [...s].every(c=>{const p=c.codePointAt(0);return p!==0&&(p<0xd800||p>0xdfff);}));
  const FIELDS=['id','language_code','vocabulary_id','sentence_id','colour_phrase_id','reason','notes','status','shown_devanagari','suggestion'];
  function rowValid(r,languageCode){
    return exact(r,FIELDS)&&uuid(r.id)&&r.language_code===languageCode&&r.status==='open'&&
      [r.vocabulary_id,r.sentence_id,r.colour_phrase_id].every(x=>x===null||uuid(x))&&
      [r.vocabulary_id,r.sentence_id,r.colour_phrase_id].filter(x=>x!==null).length===1&&
      ['pronunciation','wrong_word','missing_image','missing_translation','needs_review'].includes(r.reason)&&
      !(r.sentence_id&&r.reason==='missing_image')&&!(r.colour_phrase_id&&r.reason==='missing_translation')&&
      (r.reason==='pronunciation'||r.suggestion===null)&&textValid(r.notes,16384)&&
      textValid(r.shown_devanagari,8192)&&textValid(r.suggestion,8192);
  }
  function partition(flags){
    const batches=[];let batch=[];
    for(const row of flags){
      if(batch.length&&(batch.length===BATCH_LIMIT||bytes(wireJson([...batch,row]))>BYTE_LIMIT)){
        batches.push(batch.map(r=>r.id));batch=[];
      }
      if(bytes(wireJson([row]))>BYTE_LIMIT)throw invalid();
      batch.push(row);
    }
    if(batch.length)batches.push(batch.map(r=>r.id));
    return batches;
  }
  function validate(d){
    if(!exact(d,['contract','ownerId','languageCode','revision','submissionId','flags','batches','createdAt'])||
      d.contract!==1||!target(d)||!uuid(d.submissionId)||!Array.isArray(d.flags)||!d.flags.length||
      !d.flags.every(r=>rowValid(r,d.languageCode))||new Set(d.flags.map(r=>r.id)).size!==d.flags.length||
      typeof d.createdAt!=='string'||!Number.isFinite(Date.parse(d.createdAt))||!same(d.batches,partition(d.flags)))throw invalid();
    return d;
  }
  const suffix=d=>d.ownerId+':'+d.languageCode+':'+d.submissionId;
  const key=d=>PREFIX+suffix(d),ackKey=(d,i)=>ACK+suffix(d)+':'+i,doneKey=d=>DONE+suffix(d);
  function receipt(value,d,i){
    const ids=d.batches[i];
    if(!ids||!exact(value,['flag_ids','count','expected_revision'])||value.count!==ids.length||
      value.expected_revision!==d.revision||!Array.isArray(value.flag_ids)||value.flag_ids.length!==ids.length||
      value.flag_ids.some(id=>!uuid(id))||new Set(value.flag_ids).size!==ids.length||
      !same([...value.flag_ids].sort(),[...ids].sort()))
      throw err('The server did not confirm exactly this original batch of reports.','KG_FLAG_RECEIPT');
    return {flag_ids:[...value.flag_ids].sort(),count:ids.length,expected_revision:d.revision};
  }
  async function fingerprint(d){
    // A compact completed marker must bind the authored text as well as IDs.
    // The browser's SHA-256 avoids retaining a second completed copy of notes.
    if(!root.crypto?.subtle)throw storageError();
    const data=new TextEncoder().encode(JSON.stringify(d));
    const digest=await root.crypto.subtle.digest('SHA-256',data);
    return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
  }
  function createStore({storage,makeId=()=>root.crypto.randomUUID(),now=()=>new Date().toISOString()}={}){
    const disk=storage||root.localStorage;
    const load=k=>{
      const raw=disk.getItem(k);if(raw===null)return null;
      const d=validate(JSON.parse(raw));if(key(d)!==k)throw invalid();return d;
    };
    const sameStored=d=>{validate(d);const old=load(key(d));if(!old||!same(old,d))throw storageError();return cp(old);};
    const progress=d=>{
      validate(d);const acknowledgedBatches=[];let confirmedCount=0;
      d.batches.forEach((ids,i)=>{const raw=disk.getItem(ackKey(d,i));if(raw!==null){
        const ack=receipt(JSON.parse(raw),d,i);acknowledgedBatches.push(i);confirmedCount+=ack.count;
      }});
      return {confirmedCount,total:d.flags.length,acknowledgedBatches};
    };
    const marker=(d,hash)=>({contract:1,ownerId:d.ownerId,languageCode:d.languageCode,
      revision:d.revision,submissionId:d.submissionId,payloadHash:hash});
    const completed=(d,hash)=>{
      const raw=disk.getItem(doneKey(d));if(raw===null)return false;
      if(!/^[0-9a-f]{64}$/.test(hash)||!same(JSON.parse(raw),marker(d,hash)))throw storageError();
      return true;
    };
    return {
      make(t,rows){
        if(!target(t)||!Array.isArray(rows)||!rows.length)throw invalid();
        const flags=rows.map(r=>{
          if(!obj(r)||Object.keys(r).some(k=>k==='id'||!FIELDS.includes(k)))throw invalid();
          return {id:makeId(),language_code:r.language_code??t.languageCode,
            vocabulary_id:r.vocabulary_id??null,sentence_id:r.sentence_id??null,colour_phrase_id:r.colour_phrase_id??null,
            reason:r.reason,notes:r.notes??null,status:r.status??'open',shown_devanagari:r.shown_devanagari??null,suggestion:r.suggestion??null};
        });
        return cp(validate({contract:1,ownerId:t.ownerId,languageCode:t.languageCode,revision:t.revision,
          submissionId:makeId(),flags,batches:partition(flags),createdAt:now()}));
      },
      put(d){
        validate(d);const old=load(key(d));if(old){if(!same(old,d))throw invalid();return cp(d);}
        // save() must verify the exact completed hash before presenting success.
        // A stale in-memory copy may not recreate pending work behind that proof.
        if(disk.getItem(doneKey(d))!==null)return cp(d);
        if(progress(d).confirmedCount)throw storageError();
        disk.setItem(key(d),JSON.stringify(d));sameStored(d);return cp(d);
      },
      list(ownerId,languageCode){
        if(!uuid(ownerId)||!lang(languageCode))return [];
        const out=[],prefix=PREFIX+ownerId+':'+languageCode+':';
        for(let i=0;i<disk.length;i++){const k=disk.key(i);if(typeof k==='string'&&k.startsWith(prefix)){
          const d=load(k);if(!d||d.ownerId!==ownerId||d.languageCode!==languageCode)throw invalid();out.push(d);
        }}
        return out.sort((a,b)=>a.createdAt.localeCompare(b.createdAt)||a.submissionId.localeCompare(b.submissionId));
      },
      sameStored,progress,completed,
      checkpoint(d,i,value){
        sameStored(d);const ack=receipt(value,d,i),k=ackKey(d,i),old=disk.getItem(k);
        if(old===null)disk.setItem(k,JSON.stringify(ack));
        if(!same(receipt(JSON.parse(disk.getItem(k)),d,i),ack))throw storageError();
        sameStored(d);return progress(d);
      },
      finish(d,hash){
        const already=completed(d,hash),old=load(key(d));
        if(!already){
          sameStored(d);if(progress(d).confirmedCount!==d.flags.length)throw storageError();
          disk.setItem(doneKey(d),JSON.stringify(marker(d,hash)));
          if(!completed(d,hash))throw storageError();
        }
        if(old){sameStored(d);disk.removeItem(key(d));if(disk.getItem(key(d))!==null)throw storageError();}
        // Keep compact ID receipts and the hash marker for exact cross-tab or
        // stale-memory reconciliation. They contain no authored report text.
      },
    };
  }
  function checkScope(o,d){
    const live=o.getScope?.();
    if(!target(d)||live?.ownerId!==d.ownerId||live.languageCode!==d.languageCode||
      live.policy?.state!=='restricted'||live.policy.revision!==d.revision)
      throw err('Account, language or permission revision changed. The original reports are retained.','KG_FLAG_SCOPE','blocked');
    if(o.offlineClient)throw err('Restricted reports require the online server. The original selection is retained.','KG_FLAG_OFFLINE','blocked');
  }
  async function owner(o,d){
    checkScope(o,d);let auth;
    try{auth=await o.client.auth.getSession();}catch(_){throw err('The report owner could not be verified.','KG_FLAG_AUTH','blocked');}
    checkScope(o,d);
    if(auth?.error||auth?.data?.session?.user?.id!==d.ownerId)
      throw err('The signed-in account no longer matches the original report owner.','KG_FLAG_OWNER','blocked');
  }
  const rpcError=e=>['40001','23505'].includes(e?.code)
    ?err('The original report IDs or permission revision conflict. They are retained for review.',e.code,'conflict')
    :['42501','PGRST301','PGRST302'].includes(e?.code)||[401,403].includes(e?.status)
      ?err('These reports are not currently permitted. Their original IDs and scope are retained.','KG_FLAG_DENIED','blocked')
      :err('This batch was not confirmed. Retry the original reports.',e?.code||'KG_FLAG_RPC');
  async function perform(o,d){
    let confirmedCount=0;
    const result=(status,error)=>({status,draft:cp(d),confirmedCount,total:d.flags.length,...(error?{error:detail(error)}:{})});
    try{
      validate(d);checkScope(o,d);
      let hash,done;
      try{hash=await fingerprint(d);done=o.store.completed(d,hash);
        if(!done)o.store.sameStored(d);
        confirmedCount=done?d.flags.length:o.store.progress(d).confirmedCount;
      }catch(_){throw storageError();}
      await owner(o,d);
      if(!done){
        const byId=new Map(d.flags.map(r=>[r.id,r]));
        for(let i=0;i<d.batches.length;i++){
          checkScope(o,d);
          let progress;
          try{o.store.sameStored(d);progress=o.store.progress(d);confirmedCount=progress.confirmedCount;}
          catch(_){throw storageError();}
          if(progress.acknowledgedBatches.includes(i))continue;
          await owner(o,d);let reply,thrown;
          try{reply=await o.client.rpc('kg_chart_f2_submit_flags',{p_expected_revision:d.revision,
            p_owner_id:d.ownerId,p_flags:d.batches[i].map(id=>cp(byId.get(id)))});}catch(error){thrown=error;}
          await owner(o,d);
          if(thrown)throw rpcError(thrown);if(reply?.error)throw rpcError(reply.error);
          if(reply?.saveDestination==='device')throw err('A device queue cannot confirm report submission.','KG_FLAG_DEVICE');
          const ack=receipt(reply?.data,d,i);
          try{progress=o.store.checkpoint(d,i,ack);confirmedCount=progress.confirmedCount;}catch(_){throw storageError();}
          // A rendering callback may not turn a durable acknowledgement into
          // a new report. A changed generation is checked before the next call.
          try{o.onProgress?.(cp(progress));}catch(_){}
        }
      }
      checkScope(o,d);
      try{o.store.finish(d,hash);}catch(_){throw storageError();}
      confirmedCount=d.flags.length;return result('saved');
    }catch(error){return result(error?.status||'pending',error);}
  }
  const inFlight=new Map();
  function save(o,d){
    try{validate(d);}catch(error){return Promise.resolve({status:'blocked',error:detail(error)});}
    const k=key(d),prior=inFlight.get(k);
    if(prior){
      if(prior.client===o.client&&same(prior.draft,d))return prior.task;
      return Promise.resolve({status:'blocked',draft:cp(d),confirmedCount:0,total:d.flags.length,
        error:detail(err('This original flag selection is already being submitted.','KG_FLAG_BUSY'))});
    }
    const original=cp(d),task=perform(o,original).finally(()=>{if(inFlight.get(k)?.task===task)inFlight.delete(k);});
    inFlight.set(k,{client:o.client,draft:original,task});return task;
  }
  root.KGFlagSave={createStore,save,validate,storagePrefix:PREFIX,receiptPrefix:ACK,completePrefix:DONE,
    batchLimit:BATCH_LIMIT,byteLimit:BYTE_LIMIT};
})(typeof window !== 'undefined' ? window : globalThis);
