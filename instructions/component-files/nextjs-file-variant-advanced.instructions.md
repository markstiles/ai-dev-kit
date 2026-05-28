
# Next.js Variant File — Advanced Patterns

**Load only when** the component has managed items, link-wrapped fields, or dynamic/external data requiring special editing-mode handling. For simple components with only datasource fields, this file is not needed.

## Page Editing — Advanced Cases

These cases extend the basic page editing pattern from the core variant instructions. Load this when the component matches one of these scenarios.

### Case 1: Managed Items with React Control
If the component has managed items and they are controlled by react for a user interaction like a carousel or tabs. This can also be indicated if the managed item variant needs a 'key' attribute for React to use.

#### Guidance for Case 1
In this case, then the items should be listed in a simple list or grid without the react control. This allows authors to see and edit all items. If the page is not in editing mode, then the react control should be used to display the items as intended. Also add a ternary condition to the first condition so that if none of the items are present and the page is in editing mode, a message is displayed to indicate no items are available to display.

### Case 2: Links Wrapping other fields
The other case is when a component has a link wrapping a field or multiple fields. The authors can't select the sub-fields to edit them if they are wrapped in a link. 

#### Guidance for Case 2
In this case, the link should be placed below the other fields so it can be selected and edited. If not in page editing mode then the link can wrap the other fields as intended.

### Case 3: Components with Dynamic/External Data (Empty State Handling)
If the component displays data from external sources, APIs, or computed results (e.g., related content, search results, filtered listings) that may be empty, but also has editable Sitecore fields (title, link, description, etc.).

#### Guidance for Case 3
**Keep a single render path.** Show the empty-state message **inside** the main component structure rather than returning early. This ensures that:
- Editable fields always render and remain selectable in Pages
- Authors can configure the component even when no dynamic data is present
- The component metadata stays attached to the DOM for Pages to recognize

```typescript
// ✅ CORRECT pattern for components with dynamic data
return (
  <section data-component="MyListingComponent">
    {/* Editable fields always render */}
    {(title?.value || isPageEditing) && (
      <Text field={title} editable={isPageEditing} />
    )}
    
    {/* Dynamic content with inline empty state */}
    {!dynamicItems || dynamicItems.length === 0 ? (
      <p className="text-muted-foreground">
        No items found. Component will be hidden on the live site.
      </p>
    ) : (
      <div>{/* Render dynamic items */}</div>
    )}
  </section>
);
```

**Note:** If the component should be completely hidden on the live site when there's no content, handle that logic in the parent/main component file that wraps the variant, not inside the variant itself.

## Managed Items Variant

### Example : Managed Items Variant
```typescript
const ComponentName: React.FC<ComponentNameProps> = (props) => {
  const { fields, params, isPageEditing = false } = props;
  
  // Early validation of required fields
  if (!fields) {
    return <NoDataFallback componentName="ComponentName" isPageEditing={isPageEditing} />;
  }
  
  // Destructure fields for cleaner access in JSX
  const { items } = fields;
  
  return (
    <section className={cn("@class-1 class-2", params?.styles)} data-component="ComponentName">
      {isPageEditing ? (
        fields.items.length === 0 ? (
          <div className="p-4 border border-dashed rounded-default border-muted/40">
            <p className="text-muted-foreground text-body-base-fluid">
              No items available to display.
            </p>
          </div>
        ) : (
          fields.items.map((item) => (
            <ManagedItem 
              fields={fields}
              params={params}
              isPageEditing={isPageEditing}
            />
          ))
        )
      ) : (
        fields.items.map((item, index) => (
          <ManagedItem 
            key={index}
            fields={fields}
            params={params}
            isPageEditing={isPageEditing}
          />
        ))
      )}
    </section>
  );
};
```

## Link Wrapper Variant

### Example : Link Wrapper Variant
```typescript
export const ComponentName: React.FC<ComponentNameProps> = (props) => {
  const { fields, isPageEditing } = props;
  
  if (!fields) {
    return <NoDataFallback componentName="ComponentName" isPageEditing={isPageEditing} />;
  }

  // Destructure fields for cleaner access and better TypeScript inference
  const { title, image, link } = fields;
  
  return (
    <div
      data-component="ComponentName"
      className="class-1 class-2"
    >
      {(isPageEditing) ? (
        <div className="text-center">
          <Text
            tag="div"
            field={description}
            className="sm:text-lg @lg:text-2xl leading-relaxed mb-6 @sm:mb-7"
            editable={isPageEditing}
          />
        </div>
        <div class="text-center"> 
          <ImageWrapper
            field={image}
            className="w-full h-full overflow-hidden aspect-square"
            wrapperClass="w-full h-full flex items-center justify-center"
            isPageEditing={isPageEditing}
          />
        </div>
        <div className="text-center">
          <Link field={link} />
        </div>
      ) : (
        <Link field={link}>
          {(title) && (
            <div className="text-center">
              <Text
                tag="div"
                field={description}
                className="sm:text-lg @lg:text-2xl leading-relaxed mb-6 @sm:mb-7"
                editable={isPageEditing}
              />
            </div>
          )}
          {(image) && (
            <div class="text-center"> 
              <ImageWrapper
                field={image}
                className="w-full h-full overflow-hidden aspect-square"
                wrapperClass="w-full h-full flex items-center justify-center"
                isPageEditing={isPageEditing}
              />
            </div>
          )}
        </Link>
      )}
    </div>
  );
};
```
