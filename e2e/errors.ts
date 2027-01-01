import type { ConsoleMessage } from '@playwright/test';

/**
 * What Firefox writes to the console when a page is left while one of its files is still coming, here the items' models,
 * which come last of all: a test that goes from one address to the next may leave at that moment (seen 51 times in 60
 * tries, M9.12). Nothing has gone wrong on a page that stays; a model that never comes shows in `data-item-models`.
 */
const LEFT_MID_DOWNLOAD = 'Failed to read data from the ReadableStream: “TypeError: Error in input stream”';

/** Whether a line on a page's console is an error for a test that allows none. */
export function isError(message: ConsoleMessage): boolean {
  return message.type() === 'error' && !message.text().includes(LEFT_MID_DOWNLOAD);
}
