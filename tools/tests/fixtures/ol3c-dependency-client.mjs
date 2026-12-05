// Fictional request shapes only; never imported or executed by the checker.
// The source contracts motivating these shapes are linked in the focused doc.
export function saveMechanism(api, lease, preservedRow) {
  return api.request(lease, 'fixture_mechanism_state', {
    method: 'POST', body: preservedRow,
    prefer: 'resolution=merge-duplicates,return=representation'
  });
}
export function saveQuiz(db, owner, answers) {
  return db.from('fixture_quiz_results').insert({
    user_id: owner, quiz_mode: 'mixed', group_id: null,
    total_questions: answers.length, correct_answers: 1, answers
  }).select().single();
}
export function loadGrammar(db) {
  return db.from('fixture_grammar_points').select('*, fixture_grammar_groups(label, id)');
}
export function readNestedView(db) {
  return db.from('fixture_outer_view').select('*');
}
export function callReviewedRoutine(db, owner) {
  return db.rpc('fixture_report', { requested_owner: owner });
}
