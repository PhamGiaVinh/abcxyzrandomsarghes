// Some IMEs finish composition before the confirming keydown, leaving only 229.
export function isThreadShortcut(event: KeyboardEvent) {
  return !event.isComposing && event.keyCode !== 229 && !event.repeat;
}
