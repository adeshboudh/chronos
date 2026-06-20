import { describe, it, expect } from "vitest";
import { cluster } from "./cluster";
import { bucketize } from "./bucket";
import type { TimelineMark, Viewport } from "./types";

const pt = (id: string, day: number): TimelineMark =>
  ({ id, kind: "event", title: id, sort_key: day, sort_key_end: day, ongoing: false, precision: "day", circa: false, entities: [], color: null });

const vp: Viewport = { centerDay: 0, dpp: 10, width: 1000, height: 400 };

describe("cluster", () => {
  it("turns a bucket over threshold into one pill and keeps sparse buckets as points", () => {
    const buckets = bucketize(
      [pt("a", 0), pt("b", 10), pt("c", 20), pt("d", 30), pt("far", 300)], // 4 in bucket 0, 1 in bucket 1
      vp,
    );
    const { points, clusters } = cluster(buckets, vp); // threshold 3
    expect(clusters).toHaveLength(1);
    expect(clusters[0].count).toBe(4);
    expect(points).toHaveLength(1);
    expect(points[0].mark.id).toBe("far");
  });
  it("exposes the pill's day bounds for click-to-zoom", () => {
    const buckets = bucketize([pt("a", 0), pt("b", 1), pt("c", 2), pt("d", 3)], vp);
    const { clusters } = cluster(buckets, vp);
    expect(clusters[0].startDay).toBe(0);    // centerDay + index*240
    expect(clusters[0].endDay).toBe(240);
    expect(clusters[0].centerDay).toBe(120);
    expect(clusters[0].x).toBe(512);         // (120-0)/10 + 500 = 512
  });
});
