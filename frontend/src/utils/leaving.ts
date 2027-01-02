type Ask = (go: () => void) => void;

let asker: Ask | null = null;

/** Goes to another page, unless the one that is open asks first and the answer is no. */
export const leaveThen = (go: () => void) => (asker ? asker(go) : go());

/** Has `ask` decide about `leaveThen` until the returned function is called. */
export const holdLeaving = (ask: Ask) => {
  asker = ask;
  return () => {
    if (asker === ask) asker = null;
  };
};
