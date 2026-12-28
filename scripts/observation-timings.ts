// Both processes use the same platform monotonic clock. Receipt includes probe overhead.
export class ObservationTimings {
  private readonly decoded: bigint[] = [];
  private readonly visible: bigint[] = [];
  private invalid = false;
  accept(line: string) {
    const begin = /^CORAX_DECODED (\d{1,3}) (\d{1,24})$/.exec(line);
    const end = /^CORAX_VISIBLE (\d{1,3})$/.exec(line);
    if (begin) {
      if (
        Number(begin[1]) !== this.decoded.length ||
        this.decoded.length >= 400
      )
        this.invalid = true;
      else this.decoded.push(BigInt(begin[2]));
    }
    if (end) {
      if (Number(end[1]) !== this.visible.length || this.visible.length >= 400)
        this.invalid = true;
      else this.visible.push(process.hrtime.bigint());
    }
  }
  verify() {
    console.log(
      "observation samples",
      this.decoded.length,
      this.visible.length,
    );
    if (
      this.invalid ||
      this.decoded.length !== 400 ||
      this.visible.length !== 400
    )
      throw new Error("missing_sample");
    const groups: number[][] = [[], [], [], []];
    for (const [i, start] of this.decoded.entries()) {
      const ms = Number(this.visible[i] - start) / 1e6;
      if (ms < 0 || (i && start <= this.decoded[i - 1]))
        throw new Error("invalid_sample_clock");
      groups[i < 300 ? i % 3 : 3].push(ms);
    }
    for (const [i, data] of groups.entries()) {
      data.sort((a, b) => a - b);
      console.log("observation ms", ["main", "alpha", "beta", "status"][i], {
        n: data.length,
        p50: data[49],
        p95: data[94],
        max: data[99],
      });
      if (data.length !== 100 || data[94] > 1000)
        throw new Error("observation_slow");
    }
  }
}
