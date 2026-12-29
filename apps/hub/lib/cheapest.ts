/** Keeps whole numbers by what each costs, and gives back the cheapest first. */
export const createHeap = () => {
  let costs = new Float64Array(1024);
  let values = new Int32Array(1024);
  let size = 0;

  const costAt = (at: number) => costs[at] ?? 0;

  const swapUp = (from: number, cost: number, value: number) => {
    let at = from;
    let parent = Math.floor((at - 1) / 2);

    while (at > 0 && costAt(parent) > cost) {
      costs[at] = costAt(parent);
      values[at] = values[parent] ?? 0;
      at = parent;
      parent = Math.floor((at - 1) / 2);
    }

    costs[at] = cost;
    values[at] = value;
  };

  const cheaperUnder = (at: number) => {
    const left = 2 * at + 1;
    const right = left + 1;

    return right < size && costAt(right) < costAt(left) ? right : left;
  };

  const sink = (cost: number, value: number) => {
    let at = 0;
    let child = cheaperUnder(at);

    while (child < size && costAt(child) < cost) {
      costs[at] = costAt(child);
      values[at] = values[child] ?? 0;
      at = child;
      child = cheaperUnder(at);
    }

    costs[at] = cost;
    values[at] = value;
  };

  return {
    clear: () => {
      size = 0;
    },
    least: () => (size === 0 ? Infinity : costAt(0)),
    pop: () => {
      const value = values[0] ?? 0;

      size -= 1;

      if (size > 0) {
        sink(costs[size] ?? 0, values[size] ?? 0);
      }

      return value;
    },
    push: (cost: number, value: number) => {
      if (size === costs.length) {
        const [moreCosts, moreValues] = [
          new Float64Array(size * 2),
          new Int32Array(size * 2),
        ];

        moreCosts.set(costs);
        moreValues.set(values);
        costs = moreCosts;
        values = moreValues;
      }

      size += 1;
      swapUp(size - 1, cost, value);
    },
  };
};
