
# Next.js Mock File — GraphQL & Special Case Patterns

**Load only when** the component uses a GraphQL data model or has special field types (link lists, video fields, enumerations). For simple Layout Service components, this file is not needed.

## GraphQL Default Mock Data

### Example : GraphQL Default Mock Data
```typescript
export const defaultMockData: ExampleComponentProps = {
  rendering: {
    uid: '{00000000-0000-0000-0000-000000000000}',
    componentName: 'ExampleComponent',
    dataSource: '/',
  },
  fields: {
    data: {
      datasource: {
        title: {
          jsonValue: {
            value: 'Example Title'
          }
        },
        description: {
          jsonValue: {
            value: '<p>This is an example rich text description.</p>'
          }
        },
        image: {
          jsonValue: {
            value: {
              src: 'https://picsum.photos/id/123/800/600',
              alt: 'Example image',
              width: 800,
              height: 600
            }
          }
        },
        link: {
          jsonValue: {
            value: {
              href: '/learn-more',
              text: 'Learn More',
              target: '_self'
            }
          }
        }
      },
      externalFields: {
        pageTitle: {
          jsonValue: {
            value: 'Page Title'
          }
        }
      }
    }
  },
  isPageEditing: false
};
```

## Special Case Field Props

### Link Lists

#### Example : Layout Service Link Lists
```typescript
{
  linkList: {
    items: [
      { 
        href: 'https://example.com',
        text: 'Learn More',
        target: '_blank',
      },
      {
        href: '/contact',
        text: 'Contact Us',
        target: '_self',
      }
    ],
  }
}
```

#### Example : GraphQL Link Lists
```typescript
{
  data: {
    datasource: {
      linkList: {
        jsonValue: {
          items: [
            { 
              href: 'https://example.com',
              text: 'Learn More',
              target: '_blank',
            },
            {
              href: '/contact',
              text: 'Contact Us',
              target: '_self',
            }
          ],
        }
      }
    }
  }
}
```

### Video Fields
For video fields, use LinkField with YouTube URLs:

#### Example : Layout Service Video Fields
```typescript
{
  video: {
    value: {
      href: 'https://www.youtube.com/watch?v=example',
      text: 'Watch Video',
      target: '_blank',
    }
  }
}
```

#### Example : GraphQL Video Fields
```typescript
{
  data: {
    datasource: {
      video: {
        jsonValue: {
          value: {
            href: 'https://www.youtube.com/watch?v=example',
            text: 'Watch Video',
            target: '_blank',
          }
        }
      }
    }
  }
}
```

### Enumerations
```typescript
export const PrimarySchemeMockData: ComponentNameProps = {
  ...defaultMockData,
  rendering: { 
    ...defaultMockData.rendering, 
    params: { ...defaultMockData.rendering.params, colorScheme: ColorScheme.PRIMARY }
  },
};

export const SecondarySchemeMockData: ComponentNameProps = {
  ...defaultMockData,
  rendering: { 
    ...defaultMockData.rendering, 
    params: { ...defaultMockData.rendering.params, colorScheme: ColorScheme.SECONDARY }
  },
};

export const AccentSchemeMockData: ComponentNameProps = {
  ...defaultMockData,
  rendering: { 
    ...defaultMockData.rendering, 
    params: { ...defaultMockData.rendering.params, colorScheme: ColorScheme.ACCENT }
  },
};
```
