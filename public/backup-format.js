// Shared whitelist for downloads and crash recovery. Do not copy live credentials or task state.
export function portableDocument(doc) {
  const { id, title, html, templateId = null, sources = [], history = [], createdAt, updatedAt } = doc;
  const record = { id, title, html, templateId, sources, history, createdAt, updatedAt };
  for (const key of ['brief','review','clauseTests','annotations','codeEvidence','reviewArchive']) {
    const value = doc[key];
    if (Array.isArray(value) ? value.length : value) record[key] = value;
  }
  return record;
}

// One document can hold 21 million body characters across its current and
// historical versions, plus 500,000 reference characters. JSON can use six
// bytes per character. Reserve room for metadata and the preview request.
export const backupRequestLimit = 130_000_000;
export const backupFileLimit = backupRequestLimit - 1_000;
export const backupVolumeTarget = 50_000_000;
