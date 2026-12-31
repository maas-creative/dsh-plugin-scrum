import {fileURLToPath} from 'node:url';
import {installSandboxDirectoryCompatibility} from './sandbox-directories.mjs';
import {installGrepCompatibility} from './grep-compat.mjs';
import {installImageCompatibility} from './image-compat.mjs';
import {installWriteCompatibility} from './write-compat.mjs';
import {createRequire} from 'node:module';

// rc.4 stores ignorable plugin records via dsh-session-store without modifying the log implementation.
export async function installSessionCompatibility(){
 await installSandboxDirectoryCompatibility();
 await installGrepCompatibility();
 await installImageCompatibility();
 await installWriteCompatibility();
 return {installed:false,path:createRequire(import.meta.url).resolve('@deepseek-ai/dsh-session')};
}

if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1])await installSessionCompatibility();
