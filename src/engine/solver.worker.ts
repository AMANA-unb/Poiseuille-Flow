import { solvePoiseuilleMultigrid } from './multigridSolver';
import type { FluidConfig, HoleLoop, Point2D, SolverFieldResult } from '../types/duct';

export interface SolverWorkerRequest {
  requestId: number;
  outerLoop: Point2D[];
  holes: HoleLoop[];
  fluid: FluidConfig;
  analyticalRefPo?: number;
  useRichardson: boolean;
  autoRefine?: boolean;
}

export type SolverWorkerResponse =
  | {
      type: 'progress';
      requestId: number;
      stage: string;
      pct: number;
    }
  | {
      type: 'result';
      requestId: number;
      result: SolverFieldResult;
    }
  | {
      type: 'error';
      requestId: number;
      message: string;
    };

interface WorkerScope {
  onmessage: ((event: MessageEvent<SolverWorkerRequest>) => void) | null;
  postMessage: (message: SolverWorkerResponse, transfer?: Transferable[]) => void;
}

const workerScope = self as unknown as WorkerScope;

workerScope.onmessage = (event: MessageEvent<SolverWorkerRequest>) => {
  const { requestId, outerLoop, holes, fluid, analyticalRefPo, useRichardson } = event.data;

  try {
    const result = solvePoiseuilleMultigrid(outerLoop, holes, fluid, analyticalRefPo, {
      useRichardson,
      autoRefine: event.data.autoRefine,
      onProgress: (stage, pct) => {
        workerScope.postMessage({ type: 'progress', requestId, stage, pct });
      },
    });

    workerScope.postMessage(
      { type: 'result', requestId, result },
      [
        result.insideMask.buffer as ArrayBuffer,
        result.wField.buffer as ArrayBuffer,
        result.wallShearField.buffer as ArrayBuffer,
      ]
    );
  } catch (err) {
    workerScope.postMessage({
      type: 'error',
      requestId,
      message: err instanceof Error ? err.message : 'Erro no motor numérico Multigrid.',
    });
  }
};
