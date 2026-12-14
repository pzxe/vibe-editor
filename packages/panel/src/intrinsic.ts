/**
 * Effects every clip has and Premiere will not remove.
 * UNVERIFIED: the exact match names. A wrong entry only means a removal is attempted and refused by Premiere.
 */
export const INTRINSIC = new Set(["AE.ADBE Motion", "AE.ADBE Opacity", "AE.ADBE Time Remapping", "AE.ADBE Vector Motion", "audioVolume", "Internal Volume Stereo", "Internal Volume Mono", "Internal Volume 5.1", "Internal Channel Volume Stereo", "Internal Panner Stereo"]);
