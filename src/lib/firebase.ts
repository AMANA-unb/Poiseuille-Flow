import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type {
  FluidConfig,
  HoleLoop,
  InputMode,
  ParametricParams,
  Point2D,
  SavedStudy,
  ShapeType,
  StudyResultsSnapshot,
} from '../types/duct';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Validate connection to Firestore on startup
async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export async function signInWithGoogle() {
  return signInWithPopup(auth, googleProvider);
}

export async function signOutUser() {
  return signOut(auth);
}

// Defensive payload sanitization synchronized with firebase-blueprint.json & firestore.rules
function sanitizeLoop(points: Point2D[], maxCount: number): Point2D[] {
  if (points.length <= maxCount) {
    return points.map((p) => ({
      x: Number.isFinite(p.x) ? Math.round(p.x * 1000) / 1000 : 0,
      y: Number.isFinite(p.y) ? Math.round(p.y * 1000) / 1000 : 0,
    }));
  }
  const step = points.length / maxCount;
  const sampled: Point2D[] = [];
  for (let i = 0; i < maxCount; i++) {
    const p = points[Math.floor(i * step)];
    sampled.push({
      x: Number.isFinite(p.x) ? Math.round(p.x * 1000) / 1000 : 0,
      y: Number.isFinite(p.y) ? Math.round(p.y * 1000) / 1000 : 0,
    });
  }
  return sampled;
}

function sanitizeHoles(holes: HoleLoop[]): HoleLoop[] {
  return holes.slice(0, 4).map((hole, idx) => ({
    id: (hole.id || `hole_${idx}`).replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 40) || `hole_${idx}`,
    points: sanitizeLoop(hole.points, 100),
  }));
}

function sanitizeFluid(fluid: FluidConfig): FluidConfig {
  return {
    name: (fluid.name || 'Fluido').trim().slice(0, 80) || 'Fluido',
    viscosityPaS: Math.min(10000, Math.max(1e-7, Number(fluid.viscosityPaS) || 0.001)),
    densityKgM3: Math.min(50000, Math.max(0.01, Number(fluid.densityKgM3) || 998.2)),
    lengthM: Math.min(1000000, Math.max(0.001, Number(fluid.lengthM) || 1)),
    flowInputMode: fluid.flowInputMode === 'velocity' ? 'velocity' : 'flowRate',
    flowRateLMin: Math.min(10000000, Math.max(1e-6, Number(fluid.flowRateLMin) || 1)),
    meanVelocityMS: Math.min(10000, Math.max(1e-6, Number(fluid.meanVelocityMS) || 0.05)),
    meshResolution: Math.min(2048, Math.max(40, Math.round(Number(fluid.meshResolution) || 256))),
  };
}

function sanitizeResults(results: StudyResultsSnapshot): StudyResultsSnapshot {
  const num = (v: number, min = 0) => (Number.isFinite(v) ? Math.max(min, v) : min);
  return {
    areaMm2: num(results.areaMm2, 1e-6),
    perimeterMm: num(results.perimeterMm, 1e-6),
    dhMm: num(results.dhMm, 1e-6),
    poDarcy: num(results.poDarcy, 1e-6),
    poFanning: num(results.poFanning, 1e-6),
    velocityRatio: num(results.velocityRatio, 1),
    saintVenantEff: Math.min(105, num(results.saintVenantEff, 0)),
    reynolds: num(results.reynolds, 0),
    dpPerMeterPa: num(results.dpPerMeterPa, 0),
    totalDpPa: num(results.totalDpPa, 0),
    headLossM: num(results.headLossM, 0),
    wallShearAvgPa: num(results.wallShearAvgPa, 0),
    wallShearMaxPa: num(results.wallShearMaxPa, 0),
    pumpingPowerW: num(results.pumpingPowerW, 0),
  };
}

export async function listUserStudies(uid: string): Promise<SavedStudy[]> {
  const path = 'studies';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('updatedAt', 'desc'),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((docSnap) => {
      const data = docSnap.data();
      const createdAt = data.createdAt instanceof Timestamp ? data.createdAt.toMillis() : Date.now();
      const updatedAt = data.updatedAt instanceof Timestamp ? data.updatedAt.toMillis() : createdAt;
      return {
        id: docSnap.id,
        ownerId: String(data.ownerId ?? uid),
        title: String(data.title ?? 'Estudo sem título'),
        notes: String(data.notes ?? ''),
        inputMode: (data.inputMode ?? 'parametric') as InputMode,
        shapeType: (data.shapeType ?? 'circle') as ShapeType,
        outerLoop: Array.isArray(data.outerLoop) ? data.outerLoop : [],
        holes: Array.isArray(data.holes) ? data.holes : [],
        params: data.params as ParametricParams,
        fluid: data.fluid as FluidConfig,
        results: data.results as StudyResultsSnapshot,
        createdAtMs: createdAt,
        updatedAtMs: updatedAt,
      };
    });
  } catch (error) {
    // Fallback if composite index on (ownerId, updatedAt) is still building
    if (error instanceof Error && error.message.toLowerCase().includes('index')) {
      try {
        const fallbackQ = query(collection(db, path), where('ownerId', '==', uid), limit(50));
        const snap = await getDocs(fallbackQ);
        return snap.docs
          .map((docSnap) => {
            const data = docSnap.data();
            const createdAt =
              data.createdAt instanceof Timestamp ? data.createdAt.toMillis() : Date.now();
            const updatedAt =
              data.updatedAt instanceof Timestamp ? data.updatedAt.toMillis() : createdAt;
            return {
              id: docSnap.id,
              ownerId: String(data.ownerId ?? uid),
              title: String(data.title ?? 'Estudo sem título'),
              notes: String(data.notes ?? ''),
              inputMode: (data.inputMode ?? 'parametric') as InputMode,
              shapeType: (data.shapeType ?? 'circle') as ShapeType,
              outerLoop: Array.isArray(data.outerLoop) ? data.outerLoop : [],
              holes: Array.isArray(data.holes) ? data.holes : [],
              params: data.params as ParametricParams,
              fluid: data.fluid as FluidConfig,
              results: data.results as StudyResultsSnapshot,
              createdAtMs: createdAt,
              updatedAtMs: updatedAt,
            };
          })
          .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
      } catch (innerError) {
        handleFirestoreError(innerError, OperationType.LIST, path);
      }
    }
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createUserStudy(params: {
  uid: string;
  title: string;
  notes: string;
  inputMode: InputMode;
  shapeType: ShapeType;
  outerLoop: Point2D[];
  holes: HoleLoop[];
  parametricParams: ParametricParams;
  fluid: FluidConfig;
  results: StudyResultsSnapshot;
}): Promise<string> {
  const studyId = `study_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const path = `studies/${studyId}`;
  const cleanTitle = params.title.trim().slice(0, 120) || 'Estudo de Seção';
  const cleanNotes = params.notes.trim().slice(0, 1000);
  const cleanOuter = sanitizeLoop(params.outerLoop, 360);
  if (cleanOuter.length < 3) {
    throw new Error('A seção precisa ter pelo menos 3 vértices válidos.');
  }

  const payload = {
    ownerId: params.uid,
    title: cleanTitle,
    notes: cleanNotes,
    inputMode: params.inputMode,
    shapeType: params.shapeType.slice(0, 40),
    outerLoop: cleanOuter,
    holes: sanitizeHoles(params.holes),
    params: { ...params.parametricParams },
    fluid: sanitizeFluid(params.fluid),
    results: sanitizeResults(params.results),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'studies', studyId), payload);
    return studyId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateStudyMetadata(studyId: string, title: string, notes: string) {
  const path = `studies/${studyId}`;
  const cleanTitle = title.trim().slice(0, 120) || 'Estudo de Seção';
  const cleanNotes = notes.trim().slice(0, 1000);
  try {
    await updateDoc(doc(db, 'studies', studyId), {
      title: cleanTitle,
      notes: cleanNotes,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteUserStudy(studyId: string) {
  const path = `studies/${studyId}`;
  try {
    await deleteDoc(doc(db, 'studies', studyId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
