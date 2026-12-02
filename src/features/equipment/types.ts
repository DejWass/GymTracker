/** A machine from the list everybody shares. */
export interface Equipment {
  id: string;
  name: string;
  manufacturer: string | null;
  /** Anything that tells this machine from a similar one, e.g. where it stands. */
  note: string | null;
  /** Added by the signed-in member: only they may rename or delete it. */
  mine: boolean;
  /** Personal: favourites are listed first. */
  favorite: boolean;
  /** Exercises this machine is linked to; `mine` links can be removed by the signed-in member. */
  links: Array<{ exerciseId: string; mine: boolean }>;
}
