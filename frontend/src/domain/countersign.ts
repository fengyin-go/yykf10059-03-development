import { allRowsSync, saveRowsSync } from '@/data/local-store'
import { readCountersign, mutateCountersign, nextId } from '@/data/countersign-store'
import type { EntryRow } from '@/data/types'
import type {
  ClaimRequiredView,
  CountersignPhoto,
  CountersignReadback,
  CountersignSheet,
  CountersignSignature,
  CountersignState,
  EvidenceState,
  RetakeClaim,
  ReviewSession,
  SignatureSummary,
  SignedPhotoSnapshot,
  SignConclusion,
  SubmitResult,
  Viewpoint,
  ViewpointPair,
} from '@/data/countersign-types'

export const VIEWPOINTS: Viewpoint[] = ['近景', '全景']

function now(): number {
  return Date.now()
}

function idsOf(photos: CountersignPhoto[]): number[] {
  return photos.map((photo) => photo.id)
}

function sortedRetakes(photos: CountersignPhoto[]): CountersignPhoto[] {
  return [...photos].sort((a, b) => a.shotOrder - b.shotOrder || a.id - b.id)
}

export function findSheet(state: CountersignState, sheetId: string): CountersignSheet | undefined {
  return state.sheets.find((sheet) => sheet.id === sheetId)
}

export function findPhoto(state: CountersignState, photoId: number): CountersignPhoto | undefined {
  return state.photos.find((photo) => photo.id === photoId)
}

export function snapshotPhoto(photo: CountersignPhoto, defectCodeAtReview: string = photo.defectCode): SignedPhotoSnapshot {
  return {
    photoId: photo.id,
    originalNo: photo.originalNo,
    fileName: photo.fileName,
    deviceCode: photo.deviceCode,
    pointCode: photo.pointCode,
    viewpoint: photo.viewpoint,
    batch: photo.batch,
    shotOrder: photo.shotOrder,
    defectCodeAtReview,
    ownershipVersion: photo.ownershipVersion,
  }
}

/**
 * 一对照片能否成为「修复前 / 修复后」。
 * 同名文件不是依据，必须同点位、同设备，且左侧受理、右侧复拍。
 */
export function canPair(
  sheet: CountersignSheet,
  before: CountersignPhoto,
  after: CountersignPhoto,
): { ok: boolean; reason?: string } {
  if (before.deviceCode !== after.deviceCode) {
    const sameName = before.fileName === after.fileName
    return {
      ok: false,
      reason: sameName
        ? `同名照片属于别的设备 ${after.deviceCode}，不能用来凑成一对`
        : `两张照片属于不同设备（${before.deviceCode} / ${after.deviceCode}），不能组成对照`,
    }
  }
  if (before.pointCode !== after.pointCode || before.pointCode !== sheet.pointCode) {
    return { ok: false, reason: '两张照片不在同一组点位，不能组成对照' }
  }
  if (after.deviceCode !== sheet.deviceCode || before.deviceCode !== sheet.deviceCode) {
    return { ok: false, reason: `照片属于设备 ${after.deviceCode}，与本单设备 ${sheet.deviceCode} 不符` }
  }
  if (before.viewpoint !== after.viewpoint) {
    return { ok: false, reason: `${before.viewpoint}与${after.viewpoint}不是同一视角，不能前后对照` }
  }
  if (before.batch !== '受理' || after.batch !== '复拍') {
    return { ok: false, reason: '对照必须是左侧受理照片与右侧复拍件' }
  }
  // 已退回/已替换的复拍件不能再次充当修复后画面；已移出仅表示归属被改，仍可按签字快照核。
  if (after.state === '已退回' || after.state === '已替换') {
    return { ok: false, reason: `${after.originalNo} 已${after.state}，不能作为修复后画面` }
  }
  if (before.state === '已退回' || before.state === '已替换') {
    return { ok: false, reason: `${before.originalNo} 已${before.state}，不能作为修复前画面` }
  }
  return { ok: true }
}

function movableState(photo: CountersignPhoto, sheetDefectCode: string, nextDefectCode: string): EvidenceState {
  if (photo.state === '已退回' || photo.state === '已替换') return photo.state
  return nextDefectCode === sheetDefectCode ? '在册' : '已移出'
}

/** 依据缺陷登记建立对照单；同一缺陷重复办理会返回同一张单。 */
export function ensureSheet(defectCode: string, reviewer: string): { ok: boolean; sheet?: CountersignSheet; message: string } {
  const { result } = mutateCountersign((state) => {
    const existing = state.sheets.find((sheet) => sheet.defectCode === defectCode)
    if (existing) return { ok: true, sheet: existing, message: '对照单已存在' }

    const defect = (allRowsSync()['defect'] ?? []).find((row) => String(row['登记编号'] ?? '') === defectCode)
    if (!defect) return { ok: false, message: `缺陷 ${defectCode} 不存在，不能办理对照` }

    const acceptance = state.photos
      .filter((photo) => photo.defectCode === defectCode && photo.batch === '受理' && photo.state === '在册')
      .sort((a, b) => a.shotOrder - b.shotOrder || a.id - b.id)
    if (!acceptance.length) {
      return { ok: false, message: `缺陷 ${defectCode} 没有受理照片，无法建立对照` }
    }

    const anchor = acceptance[0]
    // 同一组点位：只收同设备、同点位的受理照片，避免别的设备的同名照片混进来。
    const group = acceptance.filter((photo) => photo.deviceCode === anchor.deviceCode && photo.pointCode === anchor.pointCode)
    const retakes = state.photos
      .filter((photo) => photo.defectCode === defectCode && photo.batch === '复拍' && photo.state === '在册'
        && photo.deviceCode === anchor.deviceCode && photo.pointCode === anchor.pointCode)

    const sheet: CountersignSheet = {
      id: `CS-${defectCode.replace(/^DEFE-/, '')}`,
      defectCode,
      defectPart: String(defect['缺陷部位'] ?? ''),
      pointCode: anchor.pointCode,
      pointName: anchor.pointName,
      deviceCode: anchor.deviceCode,
      status: '待复核',
      acceptancePhotoIds: idsOf(group),
      retakePhotoIds: idsOf(sortedRetakes(retakes)),
      reviewer,
      collector: anchor.collector,
      createdAt: now(),
      updatedAt: now(),
      version: 1,
    }
    state.sheets.push(sheet)
    return { ok: true, sheet, message: `已为 ${defectCode} 建立对照单 ${sheet.id}` }
  })
  return result
}

/** 对照视图：同一组点位下逐个视角并排近景与全景，复拍件按拍摄次序排列。 */
export function buildPairs(state: CountersignState, sheet: CountersignSheet): ViewpointPair[] {
  const pairs: ViewpointPair[] = []
  for (const viewpoint of VIEWPOINTS) {
    const acceptanceAll = sheet.acceptancePhotoIds
      .map((id) => findPhoto(state, id))
      .filter((photo): photo is CountersignPhoto => Boolean(photo))
    const acceptance = acceptanceAll
      .filter((photo) => photo.viewpoint === viewpoint && photo.deviceCode === sheet.deviceCode && photo.pointCode === sheet.pointCode)
      .sort((a, b) => a.shotOrder - b.shotOrder || a.id - b.id)

    const retakeAll = sheet.retakePhotoIds
      .map((id) => findPhoto(state, id))
      .filter((photo): photo is CountersignPhoto => Boolean(photo))
    const retakes = sortedRetakes(retakeAll.filter((photo) =>
      photo.viewpoint === viewpoint && photo.deviceCode === sheet.deviceCode && photo.pointCode === sheet.pointCode))

    const before = acceptance.find((photo) => photo.state === '在册') ?? acceptance[0]
    const after = retakes.find((photo) => photo.state === '在册') ?? retakes[retakes.length - 1]
    if (!before && !after) continue

    const excludedSameName = state.photos
      .filter((photo) => before && photo.fileName === before.fileName && photo.deviceCode !== sheet.deviceCode)
      .map((photo) => ({ photo, reason: `同名照片属于别的设备 ${photo.deviceCode}，不能用来凑成一对` }))

    let ok = false
    let reason: string | undefined
    if (!before) reason = '缺少缺陷受理时的近景/全景照片'
    else if (!after) reason = '还没有复拍件，需要接班人补拍'
    else {
      const check = canPair(sheet, before, after)
      ok = check.ok
      reason = check.reason
    }

    pairs.push({
      viewpoint,
      before: before ?? null,
      after: after ?? null,
      retakes,
      acceptance,
      retakeCandidates: retakes,
      excludedSameName,
      ok,
      reason,
    })
  }
  return pairs
}

export type SheetView = {
  sheet: CountersignSheet
  pairs: ViewpointPair[]
}

export function getSheetView(sheetId: string): SheetView | null {
  const state = readCountersign()
  const sheet = findSheet(state, sheetId)
  if (!sheet) return null
  return { sheet, pairs: buildPairs(state, sheet) }
}

/** 打开/续核会话：锁屏中断后重新打开，仍核同一组原图。 */
export function openReviewSession(input: {
  sheetId: string
  reviewer: string
  beforePhotoId?: number
  afterPhotoId?: number
}): { ok: boolean; session?: ReviewSession; message: string } {
  const { result } = mutateCountersign((state) => {
    const sheet = findSheet(state, input.sheetId)
    if (!sheet) return { ok: false, message: '对照单不存在' }

    const existing = state.sessions.find((session) => session.sheetId === input.sheetId && session.reviewer === input.reviewer)
    if (existing) {
      return { ok: true, session: existing, message: '已恢复上次续核的对照原图' }
    }

    const before = input.beforePhotoId
      ? findPhoto(state, input.beforePhotoId)
      : findPhoto(state, sheet.acceptancePhotoIds[0])
    const after = input.afterPhotoId
      ? findPhoto(state, input.afterPhotoId)
      : sortedRetakes(state.photos.filter((photo) => sheet.retakePhotoIds.includes(photo.id)))[0]
    if (!before) return { ok: false, message: '没有可核对的受理照片' }
    if (!after) return { ok: false, message: '还没有复拍件，无法核对前后照片' }

    const session: ReviewSession = {
      sheetId: sheet.id,
      reviewer: input.reviewer,
      beforePhotoId: before.id,
      afterPhotoId: after.id,
      sheetVersion: sheet.version,
      openedSnapshot: [snapshotPhoto(before, sheet.defectCode), snapshotPhoto(after, sheet.defectCode)],
      openedAt: now(),
      updatedAt: now(),
    }
    state.sessions.push(session)
    return { ok: true, session, message: '已打开对照原图' }
  })
  return result
}

export function getReviewSession(sheetId: string, reviewer: string): ReviewSession | null {
  const state = readCountersign()
  return state.sessions.find((session) => session.sheetId === sheetId && session.reviewer === reviewer) ?? null
}

/** 明确重新打开：把手里的会话对齐到当前照片与版本，旧快照仍留在历史签字里。 */
export function refreshReviewSession(input: {
  sheetId: string
  reviewer: string
  beforePhotoId?: number
  afterPhotoId?: number
}): { ok: boolean; session?: ReviewSession; message: string } {
  const { result } = mutateCountersign((state) => {
    const sheet = findSheet(state, input.sheetId)
    if (!sheet) return { ok: false, message: '对照单不存在' }
    const session = state.sessions.find((item) => item.sheetId === sheet.id && item.reviewer === input.reviewer)
    if (!session) return { ok: true, session: openReviewSession(input).session, message: '已新建核对会话' }

    const before = input.beforePhotoId
      ? findPhoto(state, input.beforePhotoId)
      : findPhoto(state, session.beforePhotoId) ?? findPhoto(state, sheet.acceptancePhotoIds[0])
    const candidates = sortedRetakes(state.photos.filter((photo) => sheet.retakePhotoIds.includes(photo.id)))
    const after = input.afterPhotoId
      ? findPhoto(state, input.afterPhotoId)
      : findPhoto(state, session.afterPhotoId) ?? candidates.find((photo) => photo.state === '在册') ?? candidates[0]
    if (!before || !after) return { ok: false, message: '当前没有可核对的前后照片' }

    session.beforePhotoId = before.id
    session.afterPhotoId = after.id
    session.sheetVersion = sheet.version
    session.openedSnapshot = [snapshotPhoto(before, sheet.defectCode), snapshotPhoto(after, sheet.defectCode)]
    session.updatedAt = now()
    return { ok: true, session, message: '已按当前原图重新打开核对' }
  })
  return result
}

function snapshotFor(state: CountersignState, session: ReviewSession | undefined, photoId: number, sheet: CountersignSheet): SignedPhotoSnapshot | null {
  // 复核员手里若仍打开着对照单，签字以他实际看到的快照为准，不因采集员改归属而回写。
  if (session) {
    const opened = session.openedSnapshot.find((snap) => snap.photoId === photoId)
    if (opened) return opened
  }
  const photo = findPhoto(state, photoId)
  return photo ? snapshotPhoto(photo, sheet.defectCode) : null
}

function writeBackDefect(
  signature: CountersignSignature,
  sheet: CountersignSheet,
  retakeState: '仍需复拍' | '无需复拍',
  nextActor: string,
): void {
  const rows = [...(allRowsSync()['defect'] ?? [])]
  const index = rows.findIndex((row) => String(row['登记编号'] ?? '') === sheet.defectCode)
  if (index < 0) return
  const previous = String(rows[index]['附注'] ?? '')
  const rejectedNote = signature.rejectedSnapshot ? `，退回 ${signature.rejectedSnapshot.originalNo}` : ''
  const note = `对照签收 ${signature.signatureNo}：${signature.conclusion}（前 ${signature.beforeSnapshot.originalNo} / 后 ${signature.afterSnapshot.originalNo}${rejectedNote}）`
  const row: EntryRow = {
    ...rows[index],
    status: signature.conclusion === '通过' ? '已确认' : '待确认',
    pending: signature.conclusion !== '通过',
    abnormal: signature.conclusion !== '通过',
    ['编号照片']: signature.beforeSnapshot.originalNo,
    ['附注']: previous ? `${previous}；${note}` : note,
    ['签字编号']: signature.signatureNo,
    ['签收结论']: signature.conclusion,
    ['复拍状态']: retakeState,
    ['承办人']: nextActor,
  }
  rows[index] = row
  saveRowsSync('defect', rows)
}

/**
 * 签收。同一 requestKey 重复提交只认第一次，返回首次签字编号，不重复落盘。
 * 签字快照取自复核员打开时看到的那组原图，可回查前后两张。
 */
export function submitSignature(input: {
  sheetId: string
  reviewer: string
  requestKey: string
  conclusion: SignConclusion
  beforePhotoId: number
  afterPhotoId: number
  rejectedPhotoId?: number
  sheetVersionAtReview?: number
}): SubmitResult {
  const { result } = mutateCountersign((state) => {
    // 没有显式幂等键时，按「单号 + 复核人 + 结论 + 前后照片」生成，
    // 刷新后重复提交同一次签收仍命中首次签字。
    const requestKey = input.requestKey && input.requestKey.trim()
      ? input.requestKey.trim()
      : `auto:${input.sheetId}|${input.reviewer}|${input.conclusion}|${input.beforePhotoId}|${input.afterPhotoId}|${input.rejectedPhotoId ?? ''}`
    const duplicate = state.signatures.find((signature) => signature.requestKey === requestKey)
    if (duplicate) {
      return { ok: true, duplicate: true, signatureNo: duplicate.signatureNo, signature: duplicate, message: '同一次签收已提交，保留首次签字编号' }
    }

    const sheet = findSheet(state, input.sheetId)
    if (!sheet) return { ok: false, duplicate: false, signatureNo: '', message: '对照单不存在' }

    const before = findPhoto(state, input.beforePhotoId)
    const after = findPhoto(state, input.afterPhotoId)
    if (!before) return { ok: false, duplicate: false, signatureNo: '', message: '修复前的照片不存在' }
    if (!after) return { ok: false, duplicate: false, signatureNo: '', message: '修复后的照片不存在' }
    if (!sheet.acceptancePhotoIds.includes(before.id)) {
      return { ok: false, duplicate: false, signatureNo: '', message: '修复前照片不在本对照单的受理照片里' }
    }
    if (!sheet.retakePhotoIds.includes(after.id)) {
      return { ok: false, duplicate: false, signatureNo: '', message: '修复后照片不在本对照单的复拍件里' }
    }
    const pair = canPair(sheet, before, after)
    if (!pair.ok) return { ok: false, duplicate: false, signatureNo: '', message: pair.reason ?? '前后照片不能组成对照' }

    const session = state.sessions.find((item) => item.sheetId === sheet.id && item.reviewer === input.reviewer)
    const beforeSnapshot = snapshotFor(state, session, before.id, sheet)
    const afterSnapshot = snapshotFor(state, session, after.id, sheet)
    if (!beforeSnapshot || !afterSnapshot) {
      return { ok: false, duplicate: false, signatureNo: '', message: '无法冻结签字时的照片快照' }
    }

    let rejectedSnapshot: SignedPhotoSnapshot | undefined
    if (input.conclusion === '退回更换') {
      const rejectedId = input.rejectedPhotoId ?? after.id
      const rejectedPhoto = findPhoto(state, rejectedId)
      if (!rejectedPhoto || !sheet.retakePhotoIds.includes(rejectedId)) {
        return { ok: false, duplicate: false, signatureNo: '', message: '退回更换必须指明本单的复拍件' }
      }
      rejectedSnapshot = snapshotFor(state, session, rejectedId, sheet) ?? undefined
      // 退回件保留在历史里，不再作为可用复拍件。
      const idx = state.photos.findIndex((photo) => photo.id === rejectedId)
      if (idx >= 0) state.photos[idx] = { ...state.photos[idx], state: '已退回' }
    }

    const signatureNo = nextId(state, 'SIG')
    const signature: CountersignSignature = {
      signatureNo,
      sheetId: sheet.id,
      requestKey,
      reviewer: input.reviewer,
      conclusion: input.conclusion,
      beforePhotoId: before.id,
      afterPhotoId: after.id,
      beforeSnapshot,
      afterSnapshot,
      rejectedSnapshot,
      sheetVersionAtReview: session?.sheetVersion ?? input.sheetVersionAtReview ?? sheet.version,
      createdAt: now(),
    }
    state.signatures.push(signature)

    sheet.status = input.conclusion === '通过' ? '已签收' : '已退回待补拍'
    if (input.conclusion === '退回更换') sheet.successor = undefined
    sheet.version += 1
    sheet.updatedAt = now()

    // 签收通过则此前领取的补拍任务到此结束；退回则等接班人重新领取。
    if (input.conclusion === '通过') {
      for (const claim of state.claims) {
        if (claim.sheetId === sheet.id) claim.status = '已补拍'
      }
    }

    writeBackDefect(
      signature,
      sheet,
      input.conclusion === '通过' ? '无需复拍' : '仍需复拍',
      input.conclusion === '通过' ? '已办结' : '待接班人领取',
    )
    return { ok: true, duplicate: false, signatureNo, signature, message: `${sheet.id} 已签收，签字编号 ${signatureNo}` }
  })
  return result
}

/**
 * 补充受理照片。只接受同设备、同点位；同名文件若属于别的设备会被明确拒绝。
 * 用于缺陷受理时照片不全、需要从现场照片索引补齐的现场情况。
 */
export function addAcceptancePhoto(input: {
  sheetId: string
  fileName: string
  viewpoint: Viewpoint
  deviceCode?: string
  capturedAt?: string
  collector?: string
}): { ok: boolean; photo?: CountersignPhoto; message: string } {
  const { result } = mutateCountersign((state) => {
    const sheet = findSheet(state, input.sheetId)
    if (!sheet) return { ok: false, message: '对照单不存在' }
    const deviceCode = input.deviceCode?.trim() || sheet.deviceCode
    if (deviceCode !== sheet.deviceCode) {
      const sameName = state.photos.some((photo) => photo.fileName === input.fileName && photo.deviceCode !== sheet.deviceCode)
      return {
        ok: false,
        message: sameName
          ? `同名照片属于别的设备 ${deviceCode}，不能用来凑成一对`
          : `照片属于设备 ${deviceCode}，与本单设备 ${sheet.deviceCode} 不符`,
      }
    }
    const seq = state.seq + 1
    state.seq = seq
    const existingAcceptance = sheet.acceptancePhotoIds
      .map((id) => findPhoto(state, id))
      .filter((photo): photo is CountersignPhoto => Boolean(photo))
    const photo: CountersignPhoto = {
      id: seq,
      originalNo: `ORIG-${sheet.pointCode}-${String(seq).padStart(4, '0')}`,
      fileName: input.fileName,
      deviceCode,
      pointCode: sheet.pointCode,
      pointName: sheet.pointName,
      viewpoint: input.viewpoint,
      batch: '受理',
      shotOrder: existingAcceptance.filter((item) => item.viewpoint === input.viewpoint).length + 1,
      defectCode: sheet.defectCode,
      collector: input.collector ?? sheet.collector,
      capturedAt: input.capturedAt ?? new Date().toISOString().slice(0, 16).replace('T', ' '),
      state: '在册',
      ownershipVersion: 1,
    }
    state.photos.push(photo)
    sheet.acceptancePhotoIds.push(photo.id)
    sheet.version += 1
    sheet.updatedAt = now()
    return { ok: true, photo, message: `受理照片 ${photo.originalNo} 已补齐` }
  })
  return result
}

/** 接班人领取实际要补拍的画面；退回件保留为补拍依据。 */
export function claimRetake(sheetId: string, successor: string): { ok: boolean; claim?: RetakeClaim; message: string } {
  const { result } = mutateCountersign((state) => {
    const sheet = findSheet(state, sheetId)
    if (!sheet) return { ok: false, message: '对照单不存在' }
    if (sheet.status !== '已退回待补拍') return { ok: false, message: `对照单当前状态为「${sheet.status}」，不需要补拍` }

    const latestReject = [...state.signatures]
      .filter((signature) => signature.sheetId === sheetId && signature.conclusion === '退回更换')
      .sort((a, b) => b.createdAt - a.createdAt)[0]
    if (!latestReject) return { ok: false, message: '没有可依据的退回签字' }

    const existing = state.claims.find((claim) => claim.sheetId === sheetId && claim.signatureNo === latestReject.signatureNo && claim.successor === successor)
    if (existing) return { ok: true, claim: existing, message: '该补拍任务已由本人领取' }

    const required: ClaimRequiredView[] = []
    for (const viewpoint of VIEWPOINTS) {
      if (latestReject.rejectedSnapshot?.viewpoint === viewpoint) {
        required.push({
          viewpoint,
          reason: `退回更换：${latestReject.rejectedSnapshot.originalNo} 不能继续使用`,
          rejectedOriginalNo: latestReject.rejectedSnapshot.originalNo,
        })
        continue
      }
      const hasRetake = sheet.retakePhotoIds
        .map((id) => findPhoto(state, id))
        .some((photo) => photo && photo.viewpoint === viewpoint && photo.deviceCode === sheet.deviceCode && photo.pointCode === sheet.pointCode && photo.state === '在册')
      if (!hasRetake) required.push({ viewpoint, reason: '该视角没有可用复拍件' })
    }

    const claim: RetakeClaim = {
      id: nextId(state, 'CLM'),
      sheetId: sheet.id,
      defectCode: sheet.defectCode,
      successor,
      required,
      signatureNo: latestReject.signatureNo,
      claimedAt: now(),
      status: '待补拍',
    }
    state.claims.push(claim)
    sheet.successor = successor
    sheet.version += 1
    sheet.updatedAt = now()
    return { ok: true, claim, message: `${successor} 已领取 ${claim.id}，按签字 ${latestReject.signatureNo} 补拍 ${required.length} 个画面` }
  })
  return result
}

/** 接班人补拍后登记新复拍件；归属与点位自动沿用对照单。 */
export function addRetakePhoto(input: {
  sheetId: string
  fileName: string
  viewpoint: Viewpoint
  capturedAt?: string
  collector?: string
}): { ok: boolean; photo?: CountersignPhoto; message: string } {
  const { result } = mutateCountersign((state) => {
    const sheet = findSheet(state, input.sheetId)
    if (!sheet) return { ok: false, message: '对照单不存在' }
    const seq = state.seq + 1
    state.seq = seq
    const existingRetakes = sheet.retakePhotoIds
      .map((id) => findPhoto(state, id))
      .filter((photo): photo is CountersignPhoto => Boolean(photo))
    const photo: CountersignPhoto = {
      id: seq,
      originalNo: `RETA-${sheet.pointCode}-${String(seq).padStart(4, '0')}`,
      fileName: input.fileName,
      deviceCode: sheet.deviceCode,
      pointCode: sheet.pointCode,
      pointName: sheet.pointName,
      viewpoint: input.viewpoint,
      batch: '复拍',
      shotOrder: existingRetakes.filter((item) => item.viewpoint === input.viewpoint).length + 1,
      defectCode: sheet.defectCode,
      collector: input.collector ?? sheet.collector,
      capturedAt: input.capturedAt ?? new Date().toISOString().slice(0, 16).replace('T', ' '),
      state: '在册',
      ownershipVersion: 1,
    }
    state.photos.push(photo)
    sheet.retakePhotoIds.push(photo.id)
    sheet.version += 1
    sheet.updatedAt = now()
    for (const claim of state.claims) {
      if (claim.sheetId === sheet.id && claim.status === '待补拍') {
        const done = claim.required.every((item) => item.viewpoint !== input.viewpoint)
        if (done) claim.status = '已补拍'
      }
    }
    return { ok: true, photo, message: `复拍件 ${photo.originalNo} 已登记` }
  })
  return result
}

/** 采集员更正照片归属：保留审计，并让持有旧快照的复核员看到版本差。 */
export function correctOwnership(photoId: number, defectCode: string, actor: string): { ok: boolean; message: string } {
  const { result } = mutateCountersign((state) => {
    const photo = findPhoto(state, photoId)
    if (!photo) return { ok: false, message: '照片不存在' }
    if (photo.defectCode === defectCode) return { ok: true, message: '归属未变化' }

    const from = photo.defectCode
    const index = state.photos.findIndex((item) => item.id === photoId)
    const referencingSheets = state.sheets.filter((sheet) => sheet.acceptancePhotoIds.includes(photoId) || sheet.retakePhotoIds.includes(photoId))
    const owningSheet = referencingSheets.find((sheet) => sheet.defectCode === from)
    const nextState = owningSheet ? movableState(photo, owningSheet.defectCode, defectCode) : photo.state

    state.photos[index] = {
      ...photo,
      defectCode,
      state: nextState,
      ownershipVersion: photo.ownershipVersion + 1,
    }

    let sheetVersionAfter = 0
    for (const sheet of referencingSheets) {
      sheet.version += 1
      sheet.updatedAt = now()
      sheetVersionAfter = Math.max(sheetVersionAfter, sheet.version)
    }

    state.audits.push({
      id: nextId(state, 'AUD'),
      photoId,
      originalNo: photo.originalNo,
      fromDefect: from,
      toDefect: defectCode,
      actor,
      at: now(),
      sheetVersionAfter,
    })
    return { ok: true, message: `${photo.originalNo} 归属由 ${from} 更正为 ${defectCode}` }
  })
  return result
}

/** 从签字编号回查复核人实际看到的前后两张（含退回件）与仍可用的原件。 */
export function photosCoveredBySignature(signatureNo: string): {
  signature: CountersignSignature | null
  before: SignedPhotoSnapshot | null
  after: SignedPhotoSnapshot | null
  rejected: SignedPhotoSnapshot | null
  resolved: { snapshot: SignedPhotoSnapshot; current: CountersignPhoto | null; state: EvidenceState | '已丢失' }[]
} {
  const state = readCountersign()
  const signature = state.signatures.find((item) => item.signatureNo === signatureNo) ?? null
  if (!signature) return { signature: null, before: null, after: null, rejected: null, resolved: [] }
  const snapshots = [signature.beforeSnapshot, signature.afterSnapshot, ...(signature.rejectedSnapshot ? [signature.rejectedSnapshot] : [])]
  return {
    signature,
    before: signature.beforeSnapshot,
    after: signature.afterSnapshot,
    rejected: signature.rejectedSnapshot ?? null,
    resolved: [...new Map(snapshots.map((snapshot) => [snapshot.originalNo, snapshot])).values()].map((snapshot) => {
      const current = state.photos.find((photo) => photo.originalNo === snapshot.originalNo) ?? null
      return { snapshot, current, state: current ? current.state : '已丢失' }
    }),
  }
}

function summarize(signature: CountersignSignature): SignatureSummary {
  return {
    signatureNo: signature.signatureNo,
    conclusion: signature.conclusion,
    reviewer: signature.reviewer,
    viewpoint: signature.beforeSnapshot.viewpoint,
    beforeOriginalNo: signature.beforeSnapshot.originalNo,
    afterOriginalNo: signature.afterSnapshot.originalNo,
    rejectedOriginalNo: signature.rejectedSnapshot?.originalNo,
    createdAt: signature.createdAt,
  }
}

/** 两人重新进入页面时的汇总：覆盖哪两张、是否还要复拍、谁接着办。 */
export function readback(sheetId: string, viewer?: string): CountersignReadback | null {
  const state = readCountersign()
  const sheet = findSheet(state, sheetId)
  if (!sheet) return null

  const signatures = state.signatures
    .filter((signature) => signature.sheetId === sheetId)
    .sort((a, b) => a.createdAt - b.createdAt)
    .map(summarize)
  const latest = signatures[signatures.length - 1] ?? null
  const latestRaw = state.signatures
    .filter((signature) => signature.sheetId === sheetId)
    .sort((a, b) => b.createdAt - a.createdAt)[0] ?? null
  const needsRetake = sheet.status === '已退回待补拍' || latest?.conclusion === '退回更换'
  const nextActor = needsRetake ? (sheet.successor ?? '待接班人领取') : sheet.status === '待复核' ? sheet.reviewer : '已办结'

  const evidenceSnapshots = latestRaw
    ? [...new Map([latestRaw.beforeSnapshot, latestRaw.afterSnapshot, ...(latestRaw.rejectedSnapshot ? [latestRaw.rejectedSnapshot] : [])]
        .map((snapshot) => [snapshot.originalNo, snapshot])).values()]
    : []
  const movedEvidence = latestRaw
    ? evidenceSnapshots
        .filter((snapshot) => {
          const current = state.photos.find((photo) => photo.originalNo === snapshot.originalNo)
          return !current || current.state !== '在册' || current.defectCode !== snapshot.defectCodeAtReview
        })
        .map((snapshot) => {
          const current = state.photos.find((photo) => photo.originalNo === snapshot.originalNo)
          return {
            photoId: snapshot.photoId,
            originalNo: snapshot.originalNo,
            state: current ? current.state : ('已丢失' as EvidenceState),
            stillUsableBySignatureNo: latestRaw.signatureNo,
          }
        })
    : []

  const session = viewer
    ? state.sessions.find((item) => item.sheetId === sheetId && item.reviewer === viewer)
    : undefined
  const openedIds = session?.openedSnapshot.map((snapshot) => snapshot.photoId) ?? []
  // 按对照单版本判断：复核员打开时的版本之后发生的归属更正，才是他手里那一版之后的变化。
  const concurrentOwnershipChanges = session
    ? session.openedSnapshot
        .map((snapshot) => ({ snapshot, current: state.photos.find((photo) => photo.originalNo === snapshot.originalNo) }))
        .filter(({ snapshot, current }) => current && current.ownershipVersion > snapshot.ownershipVersion)
        .map(({ snapshot, current }) => ({
          photoId: snapshot.photoId,
          originalNo: snapshot.originalNo,
          fromDefect: snapshot.defectCodeAtReview,
          toDefect: current!.defectCode,
          sheetVersionAfter: sheet.version,
        }))
        .map(({ photoId, originalNo, fromDefect, toDefect, sheetVersionAfter }) => {
          const audit = state.audits.find((item) => item.photoId === photoId && item.fromDefect === fromDefect && item.toDefect === toDefect)
          return audit ?? { id: `live-${photoId}`, photoId, originalNo, fromDefect, toDefect, actor: '', at: 0, sheetVersionAfter }
        })
    : []

  const previousRejections = state.signatures
    .filter((signature) => signature.sheetId === sheetId && signature.conclusion === '退回更换' && signature.rejectedSnapshot)
    .map((signature) => ({
      signatureNo: signature.signatureNo,
      originalNo: signature.rejectedSnapshot!.originalNo,
      photoId: signature.rejectedSnapshot!.photoId,
    }))

  return {
    sheet,
    signatures,
    latestSignature: latest,
    coveredOriginalNos: latestRaw
      ? { before: latestRaw.beforeSnapshot.originalNo, after: latestRaw.afterSnapshot.originalNo }
      : null,
    needsRetake,
    nextActor,
    movedEvidence,
    concurrentOwnershipChanges,
    heldVersion: session ? session.sheetVersion : null,
    currentVersion: sheet.version,
    previousRejections,
  }
}

/** 缺陷待办：哪些缺陷已有对照单、哪些还缺复拍。 */
export function listDefectSheets(): { defectCode: string; sheetId: string | null; needsRetake: boolean; nextActor: string }[] {
  const state = readCountersign()
  const defects = allRowsSync()['defect'] ?? []
  return defects.map((defect) => {
    const defectCode = String(defect['登记编号'] ?? '')
    const sheet = state.sheets.find((item) => item.defectCode === defectCode)
    if (!sheet) return { defectCode, sheetId: null, needsRetake: false, nextActor: '未办理对照' }
    const summary = readback(sheet.id)
    return {
      defectCode,
      sheetId: sheet.id,
      needsRetake: Boolean(summary?.needsRetake),
      nextActor: summary?.nextActor ?? '未知',
    }
  })
}

export function getClaimBySignature(signatureNo: string): RetakeClaim | null {
  const state = readCountersign()
  return state.claims.find((claim) => claim.signatureNo === signatureNo) ?? null
}

export function getSheet(sheetId: string): CountersignSheet | null {
  const state = readCountersign()
  return findSheet(state, sheetId) ?? null
}

export function listSheets(): CountersignSheet[] {
  return readCountersign().sheets
}

export function getCountersignState(): CountersignState {
  return readCountersign()
}
