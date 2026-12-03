// Shared workflow rules for the internal app and private crew links.
(function(root){
  const labels={production:"ทีมถ่ายทำ",post:"ทีมโพสต์",shared:"งานร่วม",both:"ทั้งสองทีม"};
  const stages={
    production:[["plan","วางแผน"],["prep","เตรียมงาน"],["shoot","ถ่ายทำ"],["handoff","ส่งฟุตเทจ"],["done","จบงานถ่าย"]],
    post:[["waiting","รับไฟล์"],["edit","ตัดต่อ"],["review","ตรวจ / แก้ไข"],["delivery","ส่งมอบ"],["done","จบงานโพสต์"]]
  };
  const type=j=>["production","post","full"].includes(j.workflow_type)?j.workflow_type:"full";
  const departments=j=>type(j)==="full"?["production","post"]:[type(j)];
  function stage(j,dep){
    const value=j[dep+"_stage"];
    if(stages[dep].some(s=>s[0]===value))return value;
    const old=j.stage||"plan";
    return dep==="production"?(["post","review","done"].includes(old)?"done":old):({post:"edit",review:"review",done:"done"}[old]||"waiting");
  }
  const taskDepartment=t=>["production","post"].includes(t.department)?t.department:"shared";
  const tasks=(j,dep)=>(Array.isArray(j.tasks)?j.tasks:[]).filter(t=>taskDepartment(t)===(dep||"shared"));
  const complete=j=>departments(j).every(dep=>stage(j,dep)==="done");
  function progress(j,dep){
    const list=dep?tasks(j,dep):(j.tasks||[]).filter(t=>taskDepartment(t)==="shared"||departments(j).includes(taskDepartment(t)));
    const d=list.filter(t=>t.done).length;
    const steps=dep?Math.round(stages[dep].findIndex(s=>s[0]===stage(j,dep))/(stages[dep].length-1)*100):Math.round(departments(j).reduce((n,k)=>n+progress(j,k).pct,0)/departments(j).length);
    // Completion is an explicit team decision, independent of checklist size.
    const done=dep?stage(j,dep)==="done":complete(j);
    const today=new Date(),day=today.getFullYear()+"-"+String(today.getMonth()+1).padStart(2,"0")+"-"+String(today.getDate()).padStart(2,"0");
    return {pct:done?100:Math.min(99,list.length?Math.round(d/list.length*100):steps),d,n:list.length,late:list.filter(t=>!t.done&&t.due&&t.due<day).length};
  }
  const name=(j,dep)=>(stages[dep].find(s=>s[0]===stage(j,dep))||stages[dep][0])[1];
  const summary=j=>departments(j).map(dep=>labels[dep]+": "+name(j,dep)).join(" · ");
  const typeName=j=>({production:"ถ่ายอย่างเดียว",post:"โพสต์อย่างเดียว",full:"ถ่าย + โพสต์"})[type(j)];
  const eligible=(assignment,dep)=>dep==="shared"||!assignment.department||assignment.department==="both"||assignment.department===dep;
  root.GearWorkflow={labels,stages,type,departments,stage,taskDepartment,tasks,complete,progress,name,summary,typeName,eligible};
})(typeof window!=="undefined"?window:globalThis);
