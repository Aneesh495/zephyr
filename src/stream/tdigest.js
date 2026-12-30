/**
 * src/stream/tdigest.js
 *
 * Ted Dunning's T-Digest online streaming quantile estimation algorithm.
 * Uses adaptive clustering where centroids at the tails (q -> 0 and q -> 1)
 * are constrained to minimal size for sub-percentile accuracy (P99, P99.9).
 */

// Stay inside the interval without multiplying a large value by a raw
// sample weight or subtracting opposite-signed extremes.
function lerp(start, end, fraction) {
  if ((start < 0) !== (end < 0)) {
    return (1 - fraction) * start + fraction * end;
  }
  return start + fraction * (end - start);
}

class Centroid {
  constructor(mean, weight) {
    this.mean = mean;
    this.weight = weight;
  }
}

export class TDigest {
  /**
   * @param {number} [delta=100] Compression parameter governing accuracy vs memory
   */
  constructor(delta = 100) {
    const compression = Number(delta);
    if (!Number.isFinite(compression) || compression <= 0) {
      throw new RangeError("T-Digest compression must be finite and positive");
    }
    this.delta = compression;
    /** @type {Array<Centroid>} */
    this.centroids = [];
    this.totalWeight = 0;
    // Include buffered observations so overflow is rejected at add(), not
    // during a later query after the input has already been accepted.
    this.acceptedWeight = 0;
    this.buffer = [];
    this.bufferLimit = 500;
  }

  /**
   * Adds an observed value with a given weight to the digest.
   *
   * @param {number} value
   * @param {number} [weight=1]
   */
  add(value, weight = 1) {
    const mean = Number(value);
    const count = Number(weight);
    if (!Number.isFinite(mean) || !Number.isFinite(count) || count <= 0) {
      throw new RangeError("T-Digest requires a finite observation and a positive finite weight");
    }
    const nextWeight = this.acceptedWeight + count;
    if (!Number.isFinite(nextWeight)) {
      throw new RangeError("T-Digest cumulative weight must remain finite");
    }
    this.acceptedWeight = nextWeight;
    this.buffer.push(new Centroid(mean, count));
    if (this.buffer.length >= this.bufferLimit) {
      this.compress();
    }
  }

  /**
   * Merges buffered points into existing centroids obeying scale function bounds.
   */
  compress() {
    if (this.buffer.length === 0) return;

    const all = this.centroids.concat(this.buffer);
    all.sort((a, b) => a.mean - b.mean);

    const totalW = this.acceptedWeight;
    this.totalWeight = totalW;

    const newCentroids = [];
    let current = all[0];
    let weightSoFar = 0;

    for (let i = 1; i < all.length; i++) {
      const next = all[i];
      const proposedWeight = current.weight + next.weight;
      const q = Math.min(1, (weightSoFar + current.weight / 2) / totalW);

      // Ted Dunning scale function k1 threshold: 4 * totalW * q * (1 - q) / delta
      // Form the bounded dimensionless factor first: 4 * totalW can
      // overflow even while the actual threshold is perfectly finite.
      const maxWeight = (totalW * (4 * q * (1 - q))) / this.delta;

      if (Number.isFinite(proposedWeight) && proposedWeight <= Math.max(1, maxWeight)) {
        // Merge into current centroid
        const combinedMean = lerp(current.mean, next.mean, next.weight / proposedWeight);
        current.mean = combinedMean;
        current.weight = proposedWeight;
      } else {
        weightSoFar += current.weight;
        newCentroids.push(current);
        current = next;
      }
    }

    newCentroids.push(current);
    this.centroids = newCentroids;
    this.buffer = [];
  }

  /**
   * Estimates the value at quantile q in [0, 1].
   *
   * @param {number} q Quantile (e.g. 0.50 for median, 0.99 for P99)
   * @returns {number} Estimated value
   */
  quantile(q) {
    const fraction = Number(q);
    if (!Number.isFinite(fraction) || fraction < 0 || fraction > 1) {
      throw new RangeError("T-Digest quantile must be between 0 and 1");
    }
    if (this.buffer.length > 0) {
      this.compress();
    }

    if (this.centroids.length === 0) {
      return 0;
    }

    if (this.centroids.length === 1) {
      return this.centroids[0].mean;
    }

    if (fraction === 0) return this.centroids[0].mean;
    if (fraction === 1) return this.centroids[this.centroids.length - 1].mean;
    const rank = fraction * this.totalWeight;
    let currentWeight = 0;

    for (let i = 0; i < this.centroids.length; i++) {
      const c = this.centroids[i];
      const nextWeight = currentWeight + c.weight;

      if (rank <= nextWeight) {
        if (i === 0) return c.mean;
        const prev = this.centroids[i - 1];
        // Linear interpolation between adjacent centroid means
        const fraction = (rank - currentWeight) / c.weight;
        return lerp(prev.mean, c.mean, fraction);
      }

      currentWeight = nextWeight;
    }

    return this.centroids[this.centroids.length - 1].mean;
  }
}
