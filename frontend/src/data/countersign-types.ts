/** 维修前后对照办理、复拍领取与签字回查的数据模型。 */

export type Viewpoint = '近景' | '全景'

/** 照片批次：缺陷受理时拍的原始照片，或维修后的复拍件。 */
export type PhotoBatch = '受理' | '复拍'

/** 照片在证据链中的状态。移出指原件被挪走或改挂到别的缺陷。 */
export type EvidenceState = '在册' | '已移出' | '已退回' | '已替换'

/** 一张现场照片的对照元数据。fileName 允许同名，deviceCode 才是归属依据。 */
export type CountersignPhoto = {
  id: number
  /** 原图编号，签字引用与回查都以它为准，永不随归属编辑改变。 */
  originalNo: string
  /** 文件名，可能与别的设备同名，不能单独作为配对依据。 */
  fileName: string
  deviceCode: string
  pointCode: string
  pointName: string
  viewpoint: Viewpoint
  batch: PhotoBatch
  /** 拍摄次序，复拍件按它排列。 */
  shotOrder: number
  /** 缺陷归属登记编号，采集员可以更正。 */
  defectCode: string
  collector: string
  capturedAt: string
  state: EvidenceState
  /** 被退回时指向替换件；被替换的照片仍留在历史里。 */
  replacedBy?: number
  /** 同一张图归属被更正过几次，用于并发核对。 */
  ownershipVersion: number
}

export type SheetStatus = '待复核' | '已签收' | '已退回待补拍' | '已办结'

/** 一张对照单，点位、近景/全景成组。 */
export type CountersignSheet = {
  id: string
  defectCode: string
  defectPart: string
  pointCode: string
  pointName: string
  deviceCode: string
  status: SheetStatus
  /** 左侧：缺陷受理时的照片（按原图编号索引）。 */
  acceptancePhotoIds: number[]
  /** 右侧：复拍件，按拍摄次序排列。 */
  retakePhotoIds: number[]
  reviewer: string
  collector: string
  /** 需要补拍时由接班人领取；未领取为空。 */
  successor?: string
  createdAt: number
  updatedAt: number
  /** 每次照片归属或单子状态变化自增，供复核员核对手里打开过的版本。 */
  version: number
}

/** 签字时冻结的照片快照，原件被挪走后仍能回查签字看到的是哪张。 */
export type SignedPhotoSnapshot = {
  photoId: number
  originalNo: string
  fileName: string
  deviceCode: string
  pointCode: string
  viewpoint: Viewpoint
  batch: PhotoBatch
  shotOrder: number
  /** 复核员签字当刻这张图的缺陷归属。 */
  defectCodeAtReview: string
  /** 打开或签字当刻的归属版本，用于识别之后被采集员改过的照片。 */
  ownershipVersion: number
}

export type SignConclusion = '通过' | '退回更换'

/** 一次签收。签字编号只保留首次生成的那一个。 */
export type CountersignSignature = {
  signatureNo: string
  sheetId: string
  /** 幂等键：同一张单重复提交只认第一次。 */
  requestKey: string
  reviewer: string
  conclusion: SignConclusion
  /** 复核员实际看到的「修复前」那一张。 */
  beforePhotoId: number
  /** 复核员实际看到的「修复后」那一张。 */
  afterPhotoId: number
  beforeSnapshot: SignedPhotoSnapshot
  afterSnapshot: SignedPhotoSnapshot
  /** 退回更换时，此前被退的是哪一张。 */
  rejectedPhotoId?: number
  rejectedSnapshot?: SignedPhotoSnapshot
  /** 对照单在复核员打开时的版本；签字按看到的版本落盘。 */
  sheetVersionAtReview: number
  createdAt: number
}

/** 复核员打开对照单时留在本机的续核会话，锁屏重开后仍核同一组原图。 */
export type ReviewSession = {
  sheetId: string
  reviewer: string
  beforePhotoId: number
  afterPhotoId: number
  /** 打开时看到的对照单版本。 */
  sheetVersion: number
  /** 打开时拍下的快照，之后不因采集员改动而回写。 */
  openedSnapshot: SignedPhotoSnapshot[]
  openedAt: number
  updatedAt: number
}

/** 接班人领取的补拍任务，记录实际要补拍的画面。 */
export type RetakeClaim = {
  id: string
  sheetId: string
  defectCode: string
  successor: string
  /** 实际要补拍的画面：视角与原因，退回件保留原图编号。 */
  required: {
    viewpoint: Viewpoint
    reason: string
    rejectedOriginalNo?: string
  }[]
  /** 按签字里的两张原图回查的前后对照。 */
  signatureNo: string
  claimedAt: number
  status: '待补拍' | '已补拍'
}

/** 照片归属更正审计，采集员改动不覆盖复核员已经看到的快照。 */
export type OwnershipAudit = {
  id: string
  photoId: number
  originalNo: string
  fromDefect: string
  toDefect: string
  actor: string
  at: number
  sheetVersionAfter: number
}

/** 同一视角下并排给出的受理照片、可用复拍件与按拍摄次序排列的复拍历史。 */
export type ViewpointPair = {
  viewpoint: Viewpoint
  before: CountersignPhoto | null
  after: CountersignPhoto | null
  retakes: CountersignPhoto[]
  acceptance: CountersignPhoto[]
  retakeCandidates: CountersignPhoto[]
  /** 与本组点名相同文件名、但属于别的设备的照片，只展示拒绝理由。 */
  excludedSameName: { photo: CountersignPhoto; reason: string }[]
  ok: boolean
  reason?: string
}

/** 接班人领取时，每个视角实际要补拍的画面。 */
export type ClaimRequiredView = {
  viewpoint: Viewpoint
  reason: string
  rejectedOriginalNo?: string
}

/** 页面重新进入时汇总的办理状态。 */
export type SignatureSummary = {
  signatureNo: string
  conclusion: SignConclusion
  reviewer: string
  viewpoint: Viewpoint
  beforeOriginalNo: string
  afterOriginalNo: string
  rejectedOriginalNo?: string
  createdAt: number
}

export type CountersignReadback = {
  sheet: CountersignSheet
  /** 这张单历次签字，按时间先后。 */
  signatures: SignatureSummary[]
  /** 最近一次签字。 */
  latestSignature: SignatureSummary | null
  /** 这次签字覆盖的「修复前 / 修复后」两张原图编号。 */
  coveredOriginalNos: { before: string; after: string } | null
  /** 缺陷是否还需要复拍。 */
  needsRetake: boolean
  /** 接着办的人：接班人、复核员或已办结。 */
  nextActor: string
  /** 签字之后原件被挪走的情况，仍能用签字快照回查。 */
  movedEvidence: { photoId: number; originalNo: string; state: EvidenceState; stillUsableBySignatureNo: string }[]
  /** 复核员打开后采集员又改过归属的照片。 */
  concurrentOwnershipChanges: OwnershipAudit[]
  /** 复核员手里仍打开的对照单版本与当前版本。 */
  heldVersion: number | null
  currentVersion: number
  /** 此前被退回的复拍件，历史里始终留着。 */
  previousRejections: { signatureNo: string; originalNo: string; photoId: number }[]
}

export type SubmitResult = {
  ok: boolean
  signatureNo: string
  duplicate: boolean
  message: string
  signature?: CountersignSignature
}

export type CountersignState = {
  photos: CountersignPhoto[]
  sheets: CountersignSheet[]
  signatures: CountersignSignature[]
  sessions: ReviewSession[]
  claims: RetakeClaim[]
  audits: OwnershipAudit[]
  seq: number
}
