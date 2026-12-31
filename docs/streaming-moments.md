# Streaming sample moments

The streaming variance accumulator retains the current count, normalized mean,
and sum of squared deviations. Let (s=2^e) be the largest observed binary
power. The recurrence on (y=x/s) is

```
delta = y - mean
mean += delta / count
M2 += delta * (y - mean)
```

When a new magnitude increases the scale, multiply the old normalized mean
by the old/new scale ratio and M2 by its square before inserting the new
observation. This follows directly from homogeneity: means scale linearly
and squared centered deviations quadratically. The ratio is a power of two,
so rescaling is exact when the result remains representable.

For count > 1, materialize sample variance as `(M2/(count-1)*s)*s`, and
materialize sample standard deviation separately as
`sqrt(M2/(count-1))*s`. Do not derive the latter from the already rounded
variance: its square may be outside binary64's range even if its root is
within it. For example, opposing values ±2^900 have exact mean zero,
infinite representable variance, and finite sample standard deviation.
With values 0 and 4×MIN_VALUE, the variance rounds to zero but the standard
deviation rounds to 3×MIN_VALUE.

The working observations have magnitude below two, limiting intermediate
squares. State and per-observation work remain O(1). This is still floating
point; extreme cancellation, large counts, tiny relative contributions and
final materialization can incur rounding, underflow or overflow. Nonfinite
observations retain the earlier propagation semantics. It is not an exact
arbitrary-precision statistical algorithm.

Run `npm test`; the normal native test runner compares 120 scaled dyadic
sequences with an independently centered two-pass oracle and checks large,
equal maximum and subnormal controls explicitly.
