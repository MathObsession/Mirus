import type { ProjectFile } from "@/lib/types";

type DirectoryHandle = { getFileHandle: (name: string, options: { create: boolean }) => Promise<{ createWritable: () => Promise<{ write: (contents: string) => Promise<void>; close: () => Promise<void> }> }>; getDirectoryHandle: (name: string, options: { create: boolean }) => Promise<DirectoryHandle> };

export async function syncProjectFiles(files: ProjectFile[]): Promise<"synced" | "unsupported"> {
  const picker = (window as Window & { showDirectoryPicker?: () => Promise<DirectoryHandle> }).showDirectoryPicker;
  if (!picker) return "unsupported";
  const root = await picker.call(window);
  for (const file of files) {
    const segments = file.path.split("/").filter(Boolean);
    const filename = segments.pop();
    if (!filename) continue;
    let directory = root;
    for (const segment of segments) directory = await directory.getDirectoryHandle(segment, { create: true });
    const handle = await directory.getFileHandle(filename, { create: true });
    const writer = await handle.createWritable();
    await writer.write(file.content);
    await writer.close();
  }
  return "synced";
}
