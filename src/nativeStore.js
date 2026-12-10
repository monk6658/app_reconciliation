import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { createSnapshotStore } from './snapshotStore.js';

const io = {
  async read(path) {
    try {
      const { data } = await Filesystem.readFile({ path, directory: Directory.Data, encoding: Encoding.UTF8 });
      return String(data);
    } catch (error) {
      const message = String(error?.message ?? error);
      if (/not found|not exist|OS-PLUG-FILE-0008/i.test(message)) return null;
      throw error;
    }
  },
  async write(path, data) {
    await Filesystem.writeFile({ path, data, directory: Directory.Data, encoding: Encoding.UTF8 });
  }
};

export const nativeStore = createSnapshotStore(io);
