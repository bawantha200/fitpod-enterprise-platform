export function sameDraft(left, right) {
  if (left === right) return true;
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object'
    || Array.isArray(left) !== Array.isArray(right)) return false;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length
    && keys.every((key) => Object.hasOwn(right, key) && sameDraft(left[key], right[key]));
}

export const draftBaseline = ({ id, version, draft_content }) => ({ id, version, draft_content });

export const matchesDraftBaseline = (base, record) => Boolean(base && record
  && base.id === record.id && base.version === record.version && sameDraft(base.draft_content, record.draft_content));

export function reviewDraft(base, local, record) {
  const knownBase = base?.id === record.id && (base.version < record.version || matchesDraftBaseline(base, record))
    ? base.draft_content : null;
  const fields = [];
  function compare(remote, edited, original, path) {
    if (remote && typeof remote === 'object') {
      Object.keys(remote).forEach((key) => compare(remote[key], edited?.[key], original?.[key], [...path, key]));
      return;
    }
    if (remote === edited) return;
    const localChange = !knownBase || edited !== original;
    const remoteChange = !knownBase || remote !== original;
    fields.push({ path, remote, local: edited, localChange, remoteChange });
  }
  compare(record.draft_content.sections, local.sections, knownBase?.sections, []);
  return { fields, knownBase: Boolean(knownBase) };
}

export function applyDraftReview(record, fields, selected) {
  const content = structuredClone(record.draft_content);
  for (const { path, local, localChange } of fields) {
    if (!localChange || !selected.includes(path.join('.'))) continue;
    const parent = path.slice(0, -1).reduce((section, key) => section[key], content.sections);
    parent[path.at(-1)] = local;
  }
  return content;
}
