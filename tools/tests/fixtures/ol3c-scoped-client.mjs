// Inert fictional source contracts. The rehearsal reads these bytes; it never imports them.
export function savePrimary(client, id, note) {
  return client.from('fixture_private_records').upsert({id, note}).select();
}

export function saveSecondary(client, id, note) {
  return client.from('fixture_secondary_records').upsert({id, note}).select();
}

export function readUnmodeledView(client) {
  return client.from('fixture_unmodeled_view').select('id,note');
}
