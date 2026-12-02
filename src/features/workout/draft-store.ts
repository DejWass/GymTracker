import { localDb } from '../../lib/local-db';
import type { DraftSession } from './types';

/** Local, durable home of the workout in progress. One draft per signed-in user. */
export interface DraftStore {
  get(userId: string): Promise<DraftSession | null>;
  put(draft: DraftSession): Promise<void>;
  remove(userId: string): Promise<void>;
}

export const draftStore: DraftStore = {
  async get(userId) {
    return (await localDb.drafts.get(userId)) ?? null;
  },
  async put(draft) {
    await localDb.drafts.put(draft);
  },
  async remove(userId) {
    await localDb.drafts.delete(userId);
  },
};
