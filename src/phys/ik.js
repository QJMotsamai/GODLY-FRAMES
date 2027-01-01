/** Inverse kinematics: analytic two-bone, FABRIK and CCD. */
import { V, Vec3, clamp } from '../core/math.js';

export function twoBoneIK(root, target, middle, end, bendDirection = V(0, 0, 1), options = {}) {
  const length1 = root.sub(middle).len(), length2 = middle.sub(end).len();
  const toTarget = target.sub(root), distance = clamp(toTarget.len(), Math.abs(length1-length2)+1e-4, length1+length2-1e-4);
  const axis = toTarget.norm();
  const bend = bendDirection.sub(axis.scale(bendDirection.dot(axis))).norm();
  const cosA = clamp((length1*length1 + distance*distance - length2*length2)/(2*length1*distance), -1, 1);
  const sinA = Math.sqrt(Math.max(0, 1-cosA*cosA));
  const newMiddle = root.addScaled(axis, length1*cosA).addScaled(bend, length1*sinA);
  const newEnd = root.addScaled(axis, distance);
  return { root: root.clone(), middle: newMiddle, end: newEnd, lengths: [length1, length2], reach: distance };
}

export function fabrik(joints, target, options = {}) {
  const points = joints.map(p => p instanceof Vec3 ? p.clone() : V(...p));
  if (points.length < 2) return points;
  const iterations = options.iterations || 12;
  const tolerance = options.tolerance || 1e-4;
  const lengths = points.slice(1).map((p, i) => p.sub(points[i]).len());
  const total = lengths.reduce((a,b)=>a+b,0);
  for (let iteration=0; iteration<iterations; iteration++) {
    if (points[points.length-1].sub(target).len() < tolerance) break;
    points[points.length-1] = target.clone();
    for (let i=points.length-2; i>=0; i--) {
      const dir = points[i].sub(points[i+1]).norm();
      points[i] = points[i+1].addScaled(dir, lengths[i]);
    }
    points[0] = joints[0] instanceof Vec3 ? joints[0].clone() : V(...joints[0]);
    for (let i=1; i<points.length; i++) {
      const dir = points[i].sub(points[i-1]).norm();
      points[i] = points[i-1].addScaled(dir, lengths[i-1]);
    }
  }
  return points;
}

export function ccd(joints, target, options = {}) {
  const points = joints.map(p => p instanceof Vec3 ? p.clone() : V(...p));
  const iterations = options.iterations || 8;
  for (let iteration=0; iteration<iterations; iteration++) {
    for (let i=points.length-2; i>=0; i--) {
      const end = points[points.length-1], joint = points[i];
      const a = end.sub(joint), b = target.sub(joint);
      if (a.len()<1e-6 || b.len()<1e-6) continue;
      const angle = Math.atan2(a.cross(b).dot(options.axis || V(0,0,1)), a.dot(b));
      const limited = clamp(angle, -(options.maxAngle || Math.PI/4), options.maxAngle || Math.PI/4);
      const q = rotationAroundAxis(a, limited, options.axis || V(0,0,1));
      for (let j=i+1; j<points.length; j++) points[j] = joint.add(q.rotate(points[j].sub(joint)));
    }
  }
  return points;
}
function rotationAroundAxis(v, angle, axis) {
  const n=axis.norm(), c=Math.cos(angle), s=Math.sin(angle);
  return { rotate: p => p.scale(c).addScaled(n.cross(p),s).addScaled(n,n.dot(p)*(1-c)) };
}
