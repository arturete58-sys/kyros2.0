/** React side of the tax engine's API (tax-service.ts): its answers as state, and whether it answers. */
import { useEffect, useState, type DependencyList } from 'react';
import { onTaxEngine, taxEngineConfigured, taxEngineUp } from './tax-service';

export interface EngineAnswer<T> {
  data: T | undefined;
  error: unknown;
  loading: boolean;
}

/**
 * The engine's answer to `run` (null or undefined: nothing to ask). An error leaves `data`
 * undefined: the screen shows that the figure is not available, never a figure of its own.
 */
export function useEngine<T>(run: () => Promise<T> | null | undefined, deps: DependencyList): EngineAnswer<T> {
  const [state, setState] = useState<EngineAnswer<T>>({ data: undefined, error: undefined, loading: false });
  useEffect(() => {
    let live = true;
    const p = run();
    if (!p) {
      setState({ data: undefined, error: undefined, loading: false });
      return;
    }
    setState((s) => ({ data: undefined, error: undefined, loading: true, ...(s.data === undefined ? {} : {}) }));
    p.then(
      (data) => live && setState({ data, error: undefined, loading: false }),
      (error) => live && setState({ data: undefined, error, loading: false }),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return state;
}

/** Whether the tax engine answers (undefined while checking). */
export function useTaxEngine(): boolean | undefined {
  const [up, setUp] = useState<boolean | undefined>(taxEngineConfigured() ? undefined : false);
  useEffect(() => {
    let live = true;
    if (taxEngineConfigured()) taxEngineUp().then((u) => live && setUp(u));
    const off = onTaxEngine((u) => live && setUp(u));
    return () => {
      live = false;
      off();
    };
  }, []);
  return up;
}
