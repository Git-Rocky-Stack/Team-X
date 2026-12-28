import { useMutation } from '@tanstack/react-query';

import { ipc } from '@/lib/ipc.js';

/**
 * Opens the native folder picker, then hands over the path; closing the picker
 * does nothing. `context` is whatever the folder is being picked for.
 */
export function usePickFolder<T = void>(
  title: string,
  onPick: (folder: string, context: T) => void,
) {
  return useMutation({
    mutationFn: (_context: T) => ipc.system.selectDirectory({ title }),
    onSuccess: ({ canceled, folderPath }, context) => {
      if (!canceled && folderPath) onPick(folderPath, context);
    },
  });
}

/** The same for one `.gguf` file. */
export function usePickModelFile(title: string, onPick: (file: string) => void) {
  return useMutation({
    mutationFn: () => ipc.system.selectGgufFile({ title }),
    onSuccess: ({ canceled, filePath }) => {
      if (!canceled && filePath) onPick(filePath);
    },
  });
}
