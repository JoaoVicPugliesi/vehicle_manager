import { createContext, useContext, useEffect, useState } from "react";
import type { VehicleService } from "../services/service";
export const ServiceContext = createContext<VehicleService | null>(null);
export const useService = () => useContext(ServiceContext)!;
export const NoticeContext = createContext<(message: string) => void>(() => {});
export function useLoad<T>(load: () => Promise<T>) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{
    load: typeof load;
    data?: T;
    error?: unknown;
  }>();
  useEffect(() => {
    let active = true;
    setResult(undefined);
    load().then(
      (data) => {
        if (active) setResult({ load, data });
      },
      (error) => {
        if (active) setResult({ load, error });
      },
    );
    return () => {
      active = false;
    };
  }, [load, attempt]);
  return {
    ...(result?.load === load ? result : {}),
    retry: () => setAttempt((n) => n + 1),
    refresh: async () => setResult({ load, data: await load() }),
  };
}
