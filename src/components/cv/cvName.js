// What a CV is called on screen: its file name, or for the demo's text-only
// sample, a description.
export function cvName(document) {
  return document.fileName ?? 'Sample CV (text only)'
}
