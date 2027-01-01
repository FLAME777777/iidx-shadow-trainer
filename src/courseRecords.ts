import { addCourseResult, courseKey } from './engine/course';
import type { Course, CourseRecord, CourseResult } from './engine/course';
import { storageKey } from './engine/identity';
import { LiveStore } from './liveStore';
import { storage } from './platform/storage';

const KEY = storageKey('course-records-v1');

function load(): ReadonlyMap<string, CourseRecord> {
  try {
    return new Map(Object.entries(JSON.parse(storage.getItem(KEY) ?? '{}') as Record<string, CourseRecord>));
  } catch {
    return new Map();
  }
}

/** 段位のコースごとの成績 */
export const courseRecords = new LiveStore<ReadonlyMap<string, CourseRecord>>(load());

export function recordCourse(course: Course, result: CourseResult): void {
  const key = courseKey(course);
  const next = new Map(courseRecords.get());
  next.set(key, addCourseResult(next.get(key), result));
  courseRecords.set(next);
  try {
    storage.setItem(KEY, JSON.stringify(Object.fromEntries(next)));
  } catch {
    // 保存できなくても、開いている間は見られる
  }
}
