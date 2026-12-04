export const categories = ['technology', 'business', 'culture', 'daily'] as const
export const levels = ['A2', 'B1', 'B2'] as const
export type Category = typeof categories[number]
export type Level = typeof levels[number]

export type LearningArticle = {
  id: string
  title: string
  category: Category
  level: Level
  description: string
  paragraphs: string[]
  glossary: Record<string, string>
}

export const articles: LearningArticle[] = [
  {
    id: 'repair-cafe', title: 'The Repair Café', category: 'technology', level: 'A2',
    description: 'A Saturday morning with the people who fix things.',
    paragraphs: [
      'On Saturday, Maya carried a broken lamp to the library. She wanted to repair it, but she did not know where to start. Inside the library, five volunteers were waiting at a long table. This was the first repair café in her neighborhood.',
      'A volunteer named Luis asked Maya to look at the lamp with him. He gave her a small tool and showed her how to open the base. Before they touched any wires, Luis made sure the lamp was unplugged. Then he pointed to a loose connection.',
      'Maya expected Luis to do the work himself. Instead, he asked her to tell him what she noticed. She moved the wire a little and saw that it did not stay in place. Luis showed her how to tighten the screw. When they finished, the lamp lit up.',
      'At the next table, a woman was learning to sew a button on her coat. Two students waited with a radio that made a strange sound. Some objects could be fixed in a few minutes. Others would need parts that the volunteers did not have.',
      'The café did not promise to fix everything. Its goal was to help people understand the things they owned. If an object could not be repaired, the volunteers explained why. They also told visitors where to find parts or how to recycle what was left.',
      'By noon, Maya had decided to come back the next month. She worked in a clothing shop and knew how to sew. She could teach someone to fix a pocket, even if she was still learning about wires. On the way home, she noticed that the lamp felt lighter in her hands.',
    ],
    glossary: {
      repair: '修理；修复', café: '咖啡馆；这里指提供修理帮助的社区活动', volunteers: '志愿者',
      volunteer: '志愿者', neighborhood: '街区；附近地区', tool: '工具', base: '底座',
      wires: '电线', unplugged: '已拔掉电源的', loose: '松动的', connection: '连接处',
      noticed: '注意到', tighten: '拧紧', screw: '螺丝', sew: '缝补',
      promise: '承诺', recycled: '回收利用', recycle: '回收利用', pocket: '口袋',
    },
  },
  {
    id: 'bus-signals', title: 'When Buses Talk to Traffic Lights', category: 'technology', level: 'B2',
    description: 'A small change to a signal can change an entire trip.',
    paragraphs: [
      'A bus can lose a surprising amount of time at intersections. Even when each delay is short, a series of red lights can make the timetable unreliable. Some cities address this problem by letting buses send a request to a traffic signal before they arrive.',
      'The request gives the signal controller a choice. It might hold a green light for a few extra seconds or shorten the current red phase. The controller still needs to allow people enough time to cross, and it may reject a request when another route is already busy.',
      'Priority can depend on whether a bus is late. Giving the same advantage to every bus might make an early one arrive even earlier, leaving a larger gap behind it. A rule that favors delayed buses can make the intervals between them more predictable.',
      'The right metric is a matter of policy as well as engineering. A junction that moves more people per minute may move fewer cars, because a bus carries several times as many passengers. Testing the system means checking those trade-offs at different hours.',
    ],
    glossary: { intersections: '交叉路口', timetable: '时刻表', unreliable: '不可靠的', controller: '控制器',
      phase: '阶段；信号灯相位', priority: '优先权', intervals: '间隔', metric: '衡量指标', junction: '交汇处', predictable: '可预测的' },
  },
  {
    id: 'bread-ledger', title: 'The Bakery Ledger', category: 'business', level: 'B1',
    description: 'What a baker learns by writing down what goes unsold.',
    paragraphs: [
      'Every evening, Ana counted the loaves that were still on the shelf. A full shelf worried her, but so did an empty one at three in the afternoon. She wanted enough bread for people coming home from work without throwing away what she had baked.',
      'For a month, she kept a simple ledger. Each line showed the date, the weather, the number of loaves baked, and the number sold. She wrote down special events nearby because a school holiday could change the rhythm of the entire street.',
      'Monday mornings seemed slow until she split the numbers by type of bread. People bought fewer large loaves on Mondays, yet they regularly bought small rolls. Ana moved part of the dough from large loaves to rolls and kept her oven schedule the same.',
      'Some decisions still required judgment. Rain was good for sales on one street and bad on another. The ledger gave Ana a place to start asking questions. The people coming through the door helped her understand the answers.',
    ],
    glossary: { ledger: '账本', loaves: '（一条条）面包', shelf: '货架', rhythm: '节奏',
      regularly: '经常地', rolls: '小面包卷', dough: '面团', judgment: '判断力' },
  },
  {
    id: 'leased-time', title: 'A Shop That Sells Time', category: 'business', level: 'B2',
    description: 'Why owning a tool can be the expensive option.',
    paragraphs: [
      'A power drill spends most of its working life in a cupboard. Its owner may use it to hang a shelf once or twice a year. For everything in between, the owner needs room to store it and a way to keep the battery healthy.',
      'A lending shop treats those idle periods as an opportunity. A customer books the drill for the weekend, and the shop handles maintenance. The customer pays for a short period of access and brings the tool back for somebody else to use.',
      'The difficult part is matching supply to the hours people want. A dozen drills may sit unused on Tuesday and all be booked on Saturday morning. A useful reservation system shows alternatives before a customer makes a trip to the shop.',
      'The shop also needs a fair way to handle damage. Weekly inspections help separate ordinary wear from accidents. Clear rules are especially important when the same tool passes through many hands in a single month.',
    ],
    glossary: { cupboard: '橱柜', idle: '闲置的', lending: '出借的', maintenance: '保养；维护',
      matching: '匹配', reservation: '预约', inspections: '检查', wear: '磨损' },
  },
  {
    id: 'story-map', title: 'A Map Made of Stories', category: 'culture', level: 'B1',
    description: 'The memories that fit between a city’s street names.',
    paragraphs: [
      'A city map can show you where to turn, but it rarely tells you what happened at the corner. In one small town, a teacher asked her class to draw places that mattered to the people who lived nearby.',
      'Sam marked an old cinema that now sold furniture. His grandmother remembered the first film she had seen there. Another student drew a well that had once supplied several houses with water.',
      'The class discovered that neighbors could remember the same place in different ways. A hall was where one person had danced at a wedding and where another had learned to vote. They wrote both stories beside the same dot.',
      'When the map went on display in the library, visitors brought new stories. The teacher left blank spaces between the notes so people could add their own. After a few weeks, those spaces were the busiest parts of the map.',
    ],
    glossary: { mattered: '有意义；重要', cinema: '电影院', furniture: '家具', supplied: '供应',
      discovered: '发现', vote: '投票', display: '展示', blank: '空白的' },
  },
  {
    id: 'open-window', title: 'Music Through an Open Window', category: 'culture', level: 'A2',
    description: 'A short song starts a conversation across the street.',
    paragraphs: [
      'Nora heard a tune while she was making tea. It came from the flat across the street. A young man was playing a guitar beside an open window. He played the same four notes again and again.',
      'Nora knew the tune from her childhood. Her father had played it when they washed the dishes together. She could remember the first part, so she sang it softly from her own window.',
      'The guitarist stopped for a moment. Then he played the first part more slowly and waited for her to sing. They finished the song together, even though neither of them knew the other person’s name.',
      'A week later, they met outside the bakery. The guitarist said he was learning songs from his aunt. Nora wrote down the title of another song and gave it to him. That evening, she heard a new tune through the window.',
    ],
    glossary: { tune: '曲调', flat: '公寓', notes: '音符', childhood: '童年',
      dishes: '餐具', softly: '轻声地', guitarist: '吉他手', neither: '两者都不' },
  },
  {
    id: 'quiet-morning', title: 'Ten Quiet Minutes', category: 'daily', level: 'A2',
    description: 'A different way to begin an ordinary morning.',
    paragraphs: [
      'Before breakfast, Jin usually checked every message on his phone. He often left the house feeling as if he was already late, even when he had plenty of time.',
      'One morning he left his phone in the hallway. He made coffee and sat by the window for ten minutes. Outside, a cyclist stopped to help a child pick up a glove. Jin had watched the same street for years, but he had never noticed how early the shops opened.',
      'The next day he did the same thing. He heard a truck, a dog, and the neighbor upstairs. The street was not quiet, but his mind felt a little quieter. He still had messages waiting when he put on his shoes.',
      'Jin kept the new habit most mornings. On busy days he took only a minute or two. Even a short pause gave him enough time to choose which thing to pay attention to first.',
    ],
    glossary: { plenty: '充足；很多', hallway: '走廊', cyclist: '骑自行车的人', glove: '手套',
      noticed: '注意到', upstairs: '楼上', habit: '习惯', pause: '短暂停顿', attention: '注意力' },
  },
  {
    id: 'seed-swap', title: 'The Seed Swap', category: 'daily', level: 'B1',
    description: 'An envelope of seeds brings the neighbors together.',
    paragraphs: [
      'At the end of summer, Helen found more tomato seeds than she could grow. She packed them into envelopes and took them to the community garden. The gardeners had left a table beside the gate for anyone who wanted to trade.',
      'Each envelope had a label with a name and a few growing tips. Helen picked a packet of beans that a neighbor had grown in the shade. Her balcony only received sunlight for part of the day, so she wanted something that could grow there.',
      'A gardener showed her how to keep the seeds dry and suggested saving a few in case the first ones did not grow. They talked about the previous winter and how cold weather had damaged a young plant.',
      'The following summer, Helen brought two packets to the same table. One held tomato seeds and the other held beans from her first harvest. The notes she added were longer than the notes she had taken home.',
    ],
    glossary: { envelopes: '信封', trade: '交换', label: '标签', shade: '阴凉处',
      balcony: '阳台', suggested: '建议', damaged: '损坏了', harvest: '收获' },
  },
]
