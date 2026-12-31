import {Context} from '@deepseek-ai/cordis';
import {checkSessionLog} from '@deepseek-ai/dsh-session';
import {ArraySessionData,SessionDataService} from '@deepseek-ai/dsh-session-data';
import {Session as StoreSession,SessionStore} from '@deepseek-ai/dsh-session-store';
export {appendPluginRecord} from '@deepseek-ai/dsh-session-store';

// Install the native state definitions used by requestHeader and tool history.
const ctx=new Context();
const data=new SessionDataService(ctx);
new SessionStore(ctx);
export const Session={create(id,events,header,inherited,mode){
 const log=checkSessionLog(id,header,events,inherited,'snapshot');
 const restoring=events?.length&&events.length!==inherited;
 return StoreSession.fromData(new ArraySessionData(log,data),{mode:mode??(restoring?'restore':'create')});
}};
