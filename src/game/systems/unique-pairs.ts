/** All unordered pairs in a list, once per distinct pair and never self-paired. */
export function uniquePairs<T>(values: readonly T[]): Array<readonly [T, T]> {
    const pairs: Array<readonly [T, T]> = [];
    for (let first = 0; first < values.length; first += 1) {
        for (let second = first + 1; second < values.length; second += 1) {
            pairs.push([values[first], values[second]]);
        }
    }
    return pairs;
}
