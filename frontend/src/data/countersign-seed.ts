import type { CountersignPhoto, CountersignSheet, CountersignState } from './countersign-types'

// 示例现场：D21 点位同一设备的一组近景/全景对照，另有同名照片挂在 D22 设备上。
function seedPhotos(): CountersignPhoto[] {
  const base = { state: '在册' as const, ownershipVersion: 1 }
  return [
    // D21 受理时的照片：近景 + 全景
    { ...base, id: 1, originalNo: 'ORIG-D21-0001', fileName: 'D21-近景.jpg', deviceCode: 'EQUI-0021', pointCode: 'D21', pointName: 'D21 减速机', viewpoint: '近景', batch: '受理', shotOrder: 1, defectCode: 'DEFE-0021', collector: '现场采集员甲', capturedAt: '2026-12-05 09:12' },
    { ...base, id: 2, originalNo: 'ORIG-D21-0002', fileName: 'D21-全景.jpg', deviceCode: 'EQUI-0021', pointCode: 'D21', pointName: 'D21 减速机', viewpoint: '全景', batch: '受理', shotOrder: 2, defectCode: 'DEFE-0021', collector: '现场采集员甲', capturedAt: '2026-12-05 09:13' },
    // D21 复拍件：按拍摄次序排列
    { ...base, id: 3, originalNo: 'RETA-D21-0001', fileName: 'D21-近景-复拍.jpg', deviceCode: 'EQUI-0021', pointCode: 'D21', pointName: 'D21 减速机', viewpoint: '近景', batch: '复拍', shotOrder: 1, defectCode: 'DEFE-0021', collector: '现场采集员乙', capturedAt: '2026-12-06 15:02' },
    { ...base, id: 4, originalNo: 'RETA-D21-0002', fileName: 'D21-全景-复拍.jpg', deviceCode: 'EQUI-0021', pointCode: 'D21', pointName: 'D21 减速机', viewpoint: '全景', batch: '复拍', shotOrder: 2, defectCode: 'DEFE-0021', collector: '现场采集员乙', capturedAt: '2026-12-06 15:04' },
    // 同名照片，但属于 D22 设备，不能用来凑对
    { ...base, id: 5, originalNo: 'ORIG-D22-0001', fileName: 'D21-近景.jpg', deviceCode: 'EQUI-0022', pointCode: 'D22', pointName: 'D22 减速机', viewpoint: '近景', batch: '受理', shotOrder: 1, defectCode: 'DEFE-0022', collector: '现场采集员甲', capturedAt: '2026-12-05 10:20' },
    // D21 曾有一张退回件，被复拍件替换后仍保留在历史里
    { ...base, state: '已退回', id: 6, originalNo: 'RETA-D21-0000', fileName: 'D21-近景-退回.jpg', deviceCode: 'EQUI-0021', pointCode: 'D21', pointName: 'D21 减速机', viewpoint: '近景', batch: '复拍', shotOrder: 0, defectCode: 'DEFE-0021', collector: '现场采集员甲', capturedAt: '2026-12-06 10:40', replacedBy: 3 },
  ]
}

function seedSheets(): CountersignSheet[] {
  return [
    {
      id: 'CS-0021',
      defectCode: 'DEFE-0021',
      defectPart: 'D21 减速机输出轴渗漏',
      pointCode: 'D21',
      pointName: 'D21 减速机',
      deviceCode: 'EQUI-0021',
      status: '待复核',
      acceptancePhotoIds: [1, 2],
      retakePhotoIds: [3, 4],
      reviewer: '复核员',
      collector: '现场采集员甲',
      createdAt: 1765200000000,
      updatedAt: 1765200000000,
      version: 1,
    },
  ]
}

export const COUNTERSIGN_SEED: CountersignState = {
  photos: seedPhotos(),
  sheets: seedSheets(),
  signatures: [],
  sessions: [],
  claims: [],
  audits: [],
  seq: 6,
}
