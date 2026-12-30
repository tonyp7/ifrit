import { Activity, Suspense, useState, type ReactNode } from "react";
import { useOutlet } from "react-router";

import { PageLoading } from "@/components/PageLoading";

/**
 * Parent route of a list and its create and edit screens. Keeps the list mounted inside
 * React's Activity boundary while a child form route is open so its page, search, sort,
 * filters, loaded rows and scroll position survive the round-trip, and discards them when
 * the user leaves the section.
 *
 * `section` keys the inner state so sibling sections at the same position in the element
 * tree (such as Companies and Users under Configuration) do not reuse one another's mounted
 * list.
 */
export function ListSection({ section, list }: { section: string; list: ReactNode }) {
  return <SectionContent key={section} list={list} />;
}

function SectionContent({ list }: { list: ReactNode }) {
  const outlet = useOutlet();
  const isListVisible = outlet === null;

  // Defer mounting the list until the list route is actually visited, so opening a form
  // directly by URL does not download or mount the lazy list page in the background.
  const [hasVisitedList, setHasVisitedList] = useState(isListVisible);
  if (isListVisible && !hasVisitedList) {
    setHasVisitedList(true);
  }

  return (
    <>
      {hasVisitedList && (
        <Activity mode={isListVisible ? "visible" : "hidden"}>
          <Suspense fallback={<PageLoading />}>{list}</Suspense>
        </Activity>
      )}
      {outlet && <Suspense fallback={<PageLoading />}>{outlet}</Suspense>}
    </>
  );
}
