/**
 * Which answers of the hub still count, where a page asks again before it has heard. One that lands
 * counts unless one asked for after it said something first, so a slow hub is heard and nothing shown
 * goes back. One that says nothing, since the hub failed, holds back none. `drop` counts none that is
 * on its way. `mark` gives what says later whether one asked for since has said something.
 */
export const createTurns = () => {
  let asked = 0;
  let heard = 0;

  return {
    ask: () => {
      asked += 1;

      return asked;
    },
    drop: () => {
      heard = asked;
    },
    mark: () => {
      const from = asked;

      return () => heard > from;
    },
    lands: (turn: number, says: boolean) => {
      const counts = turn > heard;

      if (counts && says) {
        heard = turn;
      }

      return counts;
    },
  };
};
