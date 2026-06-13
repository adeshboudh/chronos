//! Deterministic xorshift64 PRNG — no external dep, reproducible across runs.

pub struct Rng {
    state: u64,
}

impl Rng {
    pub fn new(seed: u64) -> Rng {
        // xorshift64 must never be seeded with 0.
        Rng { state: if seed == 0 { 0x9E3779B97F4A7C15 } else { seed } }
    }

    pub fn next_u64(&mut self) -> u64 {
        let mut x = self.state;
        x ^= x << 13;
        x ^= x >> 7;
        x ^= x << 17;
        self.state = x;
        x
    }

    /// Uniform in `[0, n)`. `n` must be > 0.
    pub fn below(&mut self, n: u64) -> u64 {
        self.next_u64() % n
    }

    /// Inclusive range `[lo, hi]`.
    pub fn range_i64(&mut self, lo: i64, hi: i64) -> i64 {
        debug_assert!(lo <= hi);
        // Cast to i128 before subtraction to avoid overflow at i64 boundaries.
        let span = ((hi as i128) - (lo as i128) + 1) as u64;
        lo + (self.below(span) as i64)
    }

    /// True with probability `pct/100`.
    pub fn chance(&mut self, pct: u64) -> bool {
        self.below(100) < pct
    }

    /// Pick one element index in `[0, len)`. `len` must be > 0.
    pub fn pick(&mut self, len: usize) -> usize {
        (self.below(len as u64)) as usize
    }
}
