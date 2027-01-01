import { describe, expect, it } from 'vitest';
import { parseReplay, replayFrame, REPLAY_FORMAT, REPLAY_LIMIT, drawTaskReplay } from '../video/TaskReplay';
const start=Date.UTC(2026,0,1);
const iso=(delta:number)=>new Date(start+delta).toISOString();
const task=(id='private-id', mode='live', offset=0)=>({
  id,executionMode:mode,status:'completed',createdAt:iso(offset),description:'PRIVATE <script>',
  output:'SECRET',error:'SECRET',requestPrompt:'PRIVATE-PROMPT',requestedAgentName:'PRIVATE-NAME',
  history:[{type:'registered',at:iso(offset),reason:'PRIVATE'},{type:'assigned',at:iso(offset+100),agentId:'PRIVATE'},
    {type:'started',at:iso(offset+200)},{type:'completed',at:iso(offset+1000)}],
});
const parse=(tasks:unknown[])=>parseReplay(JSON.stringify({format:'offis-tasks-v1',exportedAt:iso(3000),tasks}));
describe('task replay privacy and timing',()=>{
  it('round trips only an allowlisted anonymous projection and accepts single exports',()=>{
    const result=parse([task(),task('SECRET-2','demo',500)]);
    expect(result.tasks.map(t=>[t.id,t.mode,t.events[0].relativeMs])).toEqual([[1,'actual',0],[2,'demo',500]]);
    const serialized=JSON.stringify(result);
    expect(serialized).not.toMatch(/PRIVATE|SECRET|private-id|2026|description|output|reason|prompt|agentId|createdAt/i);
    expect(parseReplay(serialized)).toEqual(result);
    expect(parseReplay(JSON.stringify(task()))).toEqual(parse([task()]));
    expect(replayFrame(result,0).visible.length).toBe(1);
    expect(replayFrame(result,.5).elapsedMs).toBe(750);
    expect(replayFrame(result,1)).toMatchObject({elapsedMs:1500,durationMs:1500,total:8,actual:1,demo:1});
    expect(replayFrame(result,1).visible).toHaveLength(8);
  });
  it('rejects duplicates, empty lists/history, bad modes or statuses, bad times and order',()=>{
    const base=task();
    for(const inputs of [[],[base,base],[{...base,history:[]}],[{...base,status:'pending'}],
      [{...base,executionMode:'unsafe'}],[{...base,createdAt:iso(1)}],
      [{...base,history:[...base.history].reverse()}],
      [{...base,history:[...base.history,base.history.at(-1)]}],
      [{...base,history:[...base.history.slice(0,3),{type:'completed',at:'2026-02-31T00:00:00.000Z'}]}],
      [{...base,history:[...base.history.slice(0,3),{type:'<img>',at:iso(1000)}]}],
      Array.from({length:51},(_,i)=>task(String(i)))]) expect(()=>parse(inputs)).toThrow();
    expect(()=>parseReplay(' '.repeat(REPLAY_LIMIT+1))).toThrow();
  });
  it('rejects unknown companion keys and absolute/noncanonical relative values',()=>{
    const result=parse([task()]);
    expect(()=>parseReplay(JSON.stringify({...result,secret:'PRIVATE'}))).toThrow();
    expect(()=>parseReplay(JSON.stringify({...result,tasks:[{...result.tasks[0],id:3}]}))).toThrow();
    expect(()=>parseReplay(JSON.stringify({format:REPLAY_FORMAT,tasks:[{...result.tasks[0],events:result.tasks[0].events.map(e=>({...e,relativeMs:e.relativeMs+start}))}]}))).toThrow();
    expect(()=>parseReplay(JSON.stringify({format:REPLAY_FORMAT,tasks:[{...result.tasks[0],events:result.tasks[0].events.map(e=>({...e,secret:'PRIVATE'}))}]}))).toThrow();
  });
  it('rejects a total above 2000 events and preserves simultaneous events with stable ordering',()=>{
    const history=[{type:'registered',at:iso(0)},...Array.from({length:1000},(_,i)=>[
      {type:'failed',at:iso(i*2+1)},{type:'retried',at:iso(i*2+2)}
    ]).flat()];
    expect(()=>parse([{...task(),status:'pending',history}])).toThrow();
    const a={...task(),status:'pending',history:[{type:'registered',at:iso(0)}]};
    const b={...a,id:'B',executionMode:'demo'};
    expect(replayFrame(parse([a,b]),0).visible.map(e=>e.id)).toEqual([1,2]);
  });
  it('renders fixed labels only',()=>{
    const labels:string[]=[];
    const canvas={fillRect(){},fillText(value:string){labels.push(value)}} as unknown as CanvasRenderingContext2D;
    drawTaskReplay(canvas,1,parse([task(),task('SECRET','demo',100)]));
    expect(labels.join(' ')).toContain('원본 영상 아님');
    expect(labels.join(' ')).toContain('독립 검증 아님');
    expect(labels.join(' ')).not.toMatch(/PRIVATE|SECRET|private-id|2026/);
  });
});
