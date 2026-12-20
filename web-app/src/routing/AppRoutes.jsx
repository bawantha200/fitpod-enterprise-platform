import { Routes } from 'react-router-dom';
import { getAppRouteElements } from './routeElements';

export default function AppRoutes() {
  return <Routes>{getAppRouteElements()}</Routes>;
}
