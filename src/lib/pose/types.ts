/**
 * 姿态识别与健美操评分的数据类型。
 *
 * 这个文件零依赖、不含运行时逻辑，只放类型和常量形状，
 * 目的是让 dtw / score / feedback / template 之间不产生循环引用。
 */

/** 单个人体关键点：MediaPipe Pose 的归一化坐标 */
export interface Landmark {
  /** 归一化 x（除以画面宽度） */
  x: number;
  /** 归一化 y（除以画面高度） */
  y: number;
  /** 相对深度，本模块不参与角度计算 */
  z: number;
  /** 可见性 0–1，作为置信度使用 */
  visibility: number;
}

/** 33 个关键点的定长数组，顺序与 MediaPipe 一致 */
export type PoseLandmarks = Landmark[];

/** 带时间戳的一帧姿态；landmarks 为 null 表示这一帧没识别到人 */
export interface PoseFrame {
  /** 相对录制/训练开始的毫秒数，严格递增 */
  t: number;
  landmarks: PoseLandmarks | null;
}

/** 8 个参与评分的关节 */
export type JointName =
  | "left_knee"
  | "right_knee"
  | "left_hip"
  | "right_hip"
  | "left_shoulder"
  | "right_shoulder"
  | "left_elbow"
  | "right_elbow";

/** 关节角度：单位度，0–180；undefined 表示该帧该关节不可信 */
export type JointAngles = Partial<Record<JointName, number>>;

/** 单帧特征向量（已做尺度归一化，与拍摄距离无关） */
export interface FrameFeatures {
  t: number;
  /** 8 个关节角，缺项 = 该关节被置信度过滤掉 */
  angles: JointAngles;
  /** 4 对左右对称差（|左−右|，度）：elbow / shoulder / hip / knee */
  asym: Partial<Record<"elbow" | "shoulder" | "hip" | "knee", number>>;
  /** 躯干相对竖直方向的倾角（度），0 = 完全直立 */
  torsoTilt: number;
  /** 这一帧可信关节数（0–8） */
  validJoints: number;
}

/** 模板录制元信息，随模板一起存库 */
export interface TemplateMeta {
  /** 录制时画面宽高，用于还原宽高比校正 */
  videoW: number;
  videoH: number;
  /** videoW / videoH，冗余存一份，避免除零 */
  aspect: number;
  /** 录制时使用的模型档位 */
  model: "lite" | "full";
  /** 实际生效的 delegate */
  delegate: "GPU" | "CPU";
  /** 量化越界被 clamp 的点数，正常应为 0 */
  clampCount: number;
  /** 录制端标识，便于排查设备差异 */
  device: string;
  /** 录制时的应用版本 */
  appVersion: string;
}

/** 段落（用于显示「当前动作」与逐段得分） */
export interface RoutineSegment {
  name: string;
  startMs: number;
  endMs: number;
  /** true = 教师未手动标记，按总时长均分 */
  auto: boolean;
}

/** 解码后的模板 */
export interface RoutineTemplate {
  frameCount: number;
  sampleFps: number;
  durationMs: number;
  meta: TemplateMeta;
  segments: RoutineSegment[];
  /** 每帧 33 点，索引 = frameIndex * 33 + landmarkIndex */
  frames: (PoseLandmarks | null)[];
}

/** 五个评分维度 */
export type DimensionKey =
  | "posture"
  | "amplitude"
  | "symmetry"
  | "completeness"
  | "rhythm";

export type DimensionScores = Record<DimensionKey, number>;

/** 逐段得分 */
export interface SegmentScore {
  name: string;
  startMs: number;
  endMs: number;
  score: number;
  /** 这一段偏差最大的关节，便于定位问题 */
  worstJoint: JointName | null;
  worstJointDeviation: number;
}

/** 反馈级别 */
export type FeedbackLevel = "good" | "info" | "warn" | "bad";

/** 一条反馈；metric 是触发它的实测数值，UI 必须显示出来 */
export interface FeedbackItem {
  code: string;
  level: FeedbackLevel;
  text: string;
  /** 实测指标值（度 / 百分比 / 秒比），便于教师复核 */
  metric: number;
  metricUnit: string;
}

/** 关节级偏差统计（供报告与反馈共用） */
export interface JointDeviation {
  joint: JointName;
  /** 平均绝对偏差（度） */
  meanAbs: number;
  /** 平均有符号偏差（学生 − 模板，度）：负 = 学生角度更小 */
  meanSigned: number;
  /** 该关节参与统计的帧数 */
  samples: number;
}

/** 评分结果 */
export type ScoreResult =
  | {
      scored: true;
      totalScore: number;
      dimensions: DimensionScores;
      segments: SegmentScore[];
      feedback: FeedbackItem[];
      jointDeviations: JointDeviation[];
      /** 有效帧比例 0–1 */
      validFrameRatio: number;
      /** DTW 覆盖到的模板帧比例 0–1 */
      coverage: number;
      /** 学生用时 / 模板时长 */
      durationRatio: number;
      /** 置信度：有效帧不足时降级展示 */
      confidence: "normal" | "low";
    }
  | {
      scored: false;
      reason: string;
      validFrameRatio: number;
      /** 仍然给出可展示的统计，避免页面空白 */
      jointDeviations: JointDeviation[];
    };
