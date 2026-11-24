import { useEffect, useRef, useState } from "react";

// Simulates a driver moving along the real road route, emitting one fix every
// `intervalMs` — identical shape to useSocketLocation's fix, so MapCanvas needs
// no test-mode special-casing.
const STEPS_ACROSS_ROUTE = 80;

export function useMockLocation(path, { playing, intervalMs = 2000 } = {}) {
  const [fix, setFix] = useState(null);
  const [finished, setFinished] = useState(false);
  const indexRef = useRef(0);

  useEffect(() => {
    if (!path?.length) return;
    indexRef.current = 0;
    setFinished(false);
    setFix({ ...path[0], timestamp: Date.now() });
  }, [path]);

  useEffect(() => {
    if (!playing || !path?.length) return;
    const id = setInterval(() => {
      const step = Math.max(1, Math.floor(path.length / STEPS_ACROSS_ROUTE));
      indexRef.current = Math.min(indexRef.current + step, path.length - 1);
      setFix({ ...path[indexRef.current], timestamp: Date.now() });
      if (indexRef.current >= path.length - 1) {
        setFinished(true);
        clearInterval(id);
      }
    }, intervalMs);
    return () => clearInterval(id);
  }, [playing, intervalMs, path]);

  const reset = () => {
    indexRef.current = 0;
    setFinished(false);
    if (path?.length) setFix({ ...path[0], timestamp: Date.now() });
  };

  return { fix, finished, reset };
}
