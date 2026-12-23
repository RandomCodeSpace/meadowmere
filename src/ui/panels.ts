// Non-startup UI strips, editor, village map, ships strip, phone check, and
// changelog bundled into one lazy chunk loaded immediately after the first frame.

export { circle, judge, overall, PhoneCheck, report } from '../phone-check';
export { NEWEST_CHANGE, unseenChanges } from './changelog';
export { ConfirmView } from './confirm';
export { DetailsView } from './details';
export { Editor } from './editor';
export { EditStrip } from './editstrip';
export { FestivalView } from './festival';
export { FishBookView } from './fishbook';
export { GoalsView } from './goals';
export { HallView } from './hall';
export { LandmarkView } from './landmark';
export { VillageMap } from './map';
export { MoodView } from './mood';
export { MerchantView, OrdersView } from './orders';
export { CheckLine, PhoneCheckView } from './phonecheck';
export { SchoolView } from './school';
export { CloudView, isStandalone, NewsView, SettingsView, VERSION } from './settings';
export { ShipsView } from './ships';
export { SkyView } from './sky';
export { SlideHand } from './slide';
