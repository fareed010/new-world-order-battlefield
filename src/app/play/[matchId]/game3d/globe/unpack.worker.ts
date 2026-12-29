import { answer } from '../offthread';
import { unpackInTurn, type Packed } from './unpack';

answer((all: readonly Packed[]) => unpackInTurn(all));
