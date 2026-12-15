/**
 * 几何体检未通过、暂不在页面展示的精选路线 ID。
 *
 * 背景：2026-12-15 逐条体检发现一批路线几何与申报里程/锚点不符（详见
 * `.tmp/routes-fix/repair-report.md`）。这些路线的 tracks 仍保留在数据文件中，
 * 修复并通过体检后从本名单移除即可恢复展示，无需改动数据条目。
 *
 * 当前分组：按地区列出本轮尚未修复的「重修」路线；已修复的 19 条不在名单内。
 */
export const HIDDEN_CURATED_ROUTE_IDS: ReadonlySet<string> = new Set([
  // 北京（5）：待核锚点/申报口径
  'bj-dacun',
  'bj-heichenlu',
  'bj-bailihualang',
  'bj-jietaisi',
  'bj-cibeiyu',
  // 海南（9）
  'hn-diaoluo',
  'hn-qiongzhong-wanning',
  'hn-jianfeng',
  'hn-limushan',
  'hn-bawangling',
  'hn-wenchang-boao',
  'hn-chengmai-haikou',
  'hn-changjiang-danzhou',
  'hn-lingshui-sanya',
  // 大理（9）
  'dl-cangshan-round',
  'dl-erhai-west',
  'dl-shuanglang-xizhou',
  'dl-jizushan',
  'dl-dali-nuodeng',
  'dl-xizhou-dali',
  'dl-dali-weishan',
  'dl-jizushan-climb',
  'dl-dali-lijiang',
  // 青岛（6）
  'qd-liuqing-yakou',
  'qd-huanwan',
  'qd-shazikou-yangkou',
  'qd-shiulaoren-yangkou',
  'qd-wanggezhuang-yangkou',
  'qd-century',
  // 青海湖（7）
  'qh-heimahe-shinaihai',
  'qh-gangca-haergai',
  'qh-tongbao',
  'qh-erlangjian-niaodao',
  'qh-haergai-xihai',
  'qh-erlangjian-jiangxigou',
  'qh-xihai-jinyintan',
  // 杭州（8）
  'hz-dongziguan',
  'hz-tianmushan',
  'hz-wenchao',
  'hz-yinghua',
  'hz-liangzhu',
  'hz-tongjianhu',
  'hz-xianghu',
  'hz-gongwang',
  // 西安（4）
  'xa-qinling-fengyu-climb',
  'xa-fengyu-return',
  'xa-taiping-zhuque',
  'xa-languan',
  // 南京（2）
  'nj-jinniuhu',
  'nj-laoshan',
  // 台州（4）
  'tz-wugen',
  'tz-hanshanhu',
  'tz-youxi',
  'tz-kuocangshan',
  // 昆明（8）
  'km-dianchi-greenway',
  'km-fuxianhu',
  'km-shilin-changhu',
  'km-dongchuan-guniu',
  'km-gaohai-road',
  'km-yangzonghai-40',
  'km-liangwangshan',
  'km-maomaoqing',
  // 深圳（2）
  'sz-haibei',
  'sz-dashahe',
  // 广州（4）
  'gz-yinggu',
  'gz-haioudao',
  'gz-dafushan',
  'gz-xinzhongzhou',
  // 武汉（4）
  'wh-luhu',
  'wh-liangzihu',
  'wh-tangxunhu',
  'wh-bafenshan',
  // 厦门（4）
  'xm-huandong',
  'xm-kongzhong',
  'xm-tianmashan',
  'xm-xinglinwan',
  // 成都（5）
  'cd-pengzhou-bailu',
  'cd-xiling-huashuiwan',
  'cd-zhaogongshan-loop',
  'cd-longquan-climb-race',
  'cd-longquanshan',
  // 重庆（6）
  'cq-nanshan',
  'cq-binjiang-full',
  'cq-qiaopingshan',
  'cq-geleshan',
  'cq-zhaomu',
  'cq-liangjiang-greenway2',
  // 上海（1）
  'sh-pujiang-countryside',
])
