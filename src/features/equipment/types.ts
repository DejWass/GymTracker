/** A machine from the list everybody shares. */
export interface Equipment {
  id: string;
  name: string;
  manufacturer: string | null;
  /** Added by the signed-in member: only they may rename or delete it. */
  mine: boolean;
  /** Personal: favourites are listed first. */
  favorite: boolean;
}
